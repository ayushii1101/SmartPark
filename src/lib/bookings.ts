import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { rangesOverlap } from "@/lib/booking";
import type { BookingRefundSummary } from "@/lib/refunds";
import type { Booking, BookingStatus, Listing, Space } from "@/lib/types";
import { normalizeVehicleRegistration, validateVehicleRegistration } from "@/lib/vehicle";

export type BusySlot = {
  space_id: string;
  start_time: string;
  end_time: string;
};

export type BookingFormValues = {
  spaceId: string;
  start: Date | null;
  end: Date | null;
  vehicleRegistration: string;
};

export type BookingFieldErrors = Partial<Record<"space" | "start" | "end" | "vehicle", string>>;

/** Mirrors the required checks in the database booking trigger. */
export function validateBookingForm(
  values: BookingFormValues,
  now = new Date(),
): BookingFieldErrors {
  const errors: BookingFieldErrors = {};
  if (!values.spaceId) errors.space = "Choose a parking space.";

  const vehicleError = validateVehicleRegistration(values.vehicleRegistration);
  if (vehicleError) errors.vehicle = vehicleError;

  if (!values.start || Number.isNaN(values.start.getTime())) {
    errors.start = "Choose a start time.";
  } else if (values.start.getTime() <= now.getTime()) {
    errors.start = "Start time must be in the future.";
  }

  if (!values.end || Number.isNaN(values.end.getTime())) {
    errors.end = "Choose an end time.";
  } else if (
    values.start &&
    !Number.isNaN(values.start.getTime()) &&
    values.end.getTime() <= values.start.getTime()
  ) {
    errors.end = "End time must be after the start time.";
  }

  return errors;
}

/** Set of space ids with a booking that overlaps the requested window. Advisory only: the database re-checks on insert. */
export function busySpaceIds(slots: BusySlot[], start: Date, end: Date): Set<string> {
  const ids = new Set<string>();
  for (const slot of slots) {
    const existing = { start: new Date(slot.start_time), end: new Date(slot.end_time) };
    if (
      !Number.isNaN(existing.start.getTime()) &&
      !Number.isNaN(existing.end.getTime()) &&
      rangesOverlap(existing, { start, end })
    ) {
      ids.add(slot.space_id);
    }
  }
  return ids;
}

export type BookingCategory = "upcoming" | "active" | "completed" | "cancelled";
export type BookingFilter = "all" | BookingCategory;

export const BOOKING_FILTERS: { value: BookingFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "upcoming", label: "Upcoming" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export type BookingLike = Pick<Booking, "status" | "start_time" | "end_time">;

/**
 * Derives the user-facing booking category from the stored status and schedule.
 * PENDING/CONFIRMED bookings move from upcoming to active to completed as time
 * passes, matching how the database treats them without rewriting the status.
 */
export function bookingCategory(booking: BookingLike, now = new Date()): BookingCategory {
  if (booking.status === "CANCELLED") return "cancelled";
  if (booking.status === "COMPLETED") return "completed";

  const start = new Date(booking.start_time);
  const end = new Date(booking.end_time);
  if (!Number.isNaN(end.getTime()) && end.getTime() <= now.getTime()) return "completed";
  if (!Number.isNaN(start.getTime()) && start.getTime() <= now.getTime()) return "active";
  return "upcoming";
}

export type BookingCounts = Record<BookingCategory, number>;

export function bookingCounts(bookings: BookingLike[], now = new Date()): BookingCounts {
  const counts: BookingCounts = { upcoming: 0, active: 0, completed: 0, cancelled: 0 };
  for (const booking of bookings) counts[bookingCategory(booking, now)] += 1;
  return counts;
}

export function filterBookings<T extends BookingLike>(
  bookings: T[],
  filter: BookingFilter,
  now = new Date(),
): T[] {
  if (filter === "all") return bookings;
  return bookings.filter((booking) => bookingCategory(booking, now) === filter);
}

/** Most recent scheduled bookings first, which keeps the dashboard list useful. */
export function recentBookings<T extends BookingLike>(bookings: T[], limit = 4): T[] {
  return [...bookings]
    .sort((a, b) => new Date(b.start_time).getTime() - new Date(a.start_time).getTime())
    .slice(0, limit);
}

export type UserBooking = Booking & {
  space: Space | null;
  listing: Listing | null;
  refund: BookingRefundSummary | null;
};

/**
 * Loads only the signed-in user's bookings, then resolves their spaces and
 * listings. The explicit user_id filter and the bookings RLS policy both keep
 * other users' records out of the result.
 */
export const userBookingsQuery = (userId: string) =>
  queryOptions({
    queryKey: ["user-bookings", userId],
    enabled: Boolean(userId),
    queryFn: async (): Promise<UserBooking[]> => {
      const { data: bookings, error } = await supabase
        .from("bookings")
        .select("*")
        .eq("user_id", userId)
        .order("start_time", { ascending: false });
      if (error) throw new BookingError(error.message, error.code);

      const rows = bookings ?? [];
      if (rows.length === 0) return [];

      const bookingIds = rows.map((booking) => booking.id);
      const { data: refunds, error: refundsError } = await supabase
        .from("booking_refunds")
        .select(
          "id,booking_id,amount_paise,refund_percentage,status,razorpay_refund_id,requested_at,processed_at,failed_at,failure_code,failure_reason,reconciliation_required,attempt_no,created_at",
        )
        .in("booking_id", bookingIds)
        .order("attempt_no", { ascending: false })
        .order("created_at", { ascending: false });

      // Refund history is supplementary: it must never hide the customer's
      // bookings. Until the refund migration has been applied (or if the
      // caller cannot read refunds), show the bookings with no refund block
      // instead of failing the whole page.
      if (refundsError) {
        console.warn(
          "[bookings] Unable to load booking refunds; continuing without refund details.",
          refundsError,
        );
      }

      // The latest attempt is what the customer needs to see (a retry replaces
      // the failed attempt, while the old row remains in the immutable ledger).
      const refundByBooking = new Map<string, BookingRefundSummary>();
      for (const refund of refunds ?? []) {
        if (!refundByBooking.has(refund.booking_id)) {
          refundByBooking.set(refund.booking_id, refund);
        }
      }

      const spaceIds = [...new Set(rows.map((booking) => booking.space_id))];
      const { data: spaces, error: spacesError } = await supabase
        .from("parking_spaces")
        .select("*")
        .in("id", spaceIds);
      if (spacesError) throw new BookingError(spacesError.message, spacesError.code);

      const spaceById = new Map((spaces ?? []).map((space) => [space.id, space]));
      const listingIds = [
        ...new Set((spaces ?? []).map((space) => space.listing_id).filter(Boolean)),
      ];

      let listings: Listing[] = [];
      if (listingIds.length > 0) {
        const { data: listingRows, error: listingsError } = await supabase
          .from("parking_listings")
          .select("*")
          .in("id", listingIds);
        if (listingsError) throw new BookingError(listingsError.message, listingsError.code);
        listings = listingRows ?? [];
      }

      const listingById = new Map(listings.map((listing) => [listing.id, listing]));
      return rows.map((booking) => {
        const space = spaceById.get(booking.space_id) ?? null;
        return {
          ...booking,
          space,
          listing: space ? (listingById.get(space.listing_id) ?? null) : null,
          refund: refundByBooking.get(booking.id) ?? null,
        };
      });
    },
  });

export type CancelBookingInput = { userId: string; bookingId: string };

/**
 * Cancels a booking owned by the signed-in user. The database trigger remains
 * authoritative for the allowed status and start-time rules.
 */
export async function cancelBooking({ userId, bookingId }: CancelBookingInput): Promise<Booking> {
  const { data, error } = await supabase
    .from("bookings")
    .update({ status: "CANCELLED" satisfies BookingStatus })
    .eq("id", bookingId)
    .eq("user_id", userId)
    .select("*")
    .single();

  if (error) throw new BookingError(cancelBookingErrorMessage(error), error.code);
  if (!data) throw new BookingError("The database did not return the cancelled booking.");
  return data;
}

export function cancelBookingErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/can no longer be cancelled|already cancelled|has started|already started/i.test(message)) {
    return "This booking can no longer be cancelled because it has started, ended, or is no longer active.";
  }
  if (/row-level security|permission denied|not authorized/i.test(message)) {
    return "You can only cancel your own bookings.";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (message) return message;
  return "We couldn't cancel this booking. Please try again.";
}

export const spacesQuery = (listingId: string) =>
  queryOptions({
    queryKey: ["listing-spaces", listingId],
    queryFn: async (): Promise<Space[]> => {
      const { data, error } = await supabase
        .from("parking_spaces")
        .select("*")
        .eq("listing_id", listingId)
        .eq("status", "ACTIVE")
        .order("space_number", { ascending: true });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

export const busySlotsQuery = (listingId: string) =>
  queryOptions({
    queryKey: ["listing-busy-slots", listingId],
    queryFn: async (): Promise<BusySlot[]> => {
      const { data, error } = await supabase.rpc("get_busy_slots", { _listing_id: listingId });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

export class BookingError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "BookingError";
    this.code = code;
  }
}

export type CreateBookingInput = {
  userId: string;
  spaceId: string;
  start: Date;
  end: Date;
  vehicleRegistration: string;
};

/**
 * Creates a booking with only customer-controlled fields. The database trigger owns
 * the price, status, ownership and overlap checks, and returns the authoritative row.
 */
export async function createBooking({
  userId,
  spaceId,
  start,
  end,
  vehicleRegistration,
}: CreateBookingInput): Promise<Booking> {
  const registration = normalizeVehicleRegistration(vehicleRegistration);
  const registrationError = validateVehicleRegistration(registration);
  if (registrationError) throw new BookingError(registrationError, "VALIDATION");

  const { data, error } = await supabase
    .from("bookings")
    .insert({
      user_id: userId,
      space_id: spaceId,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      vehicle_registration: registration,
    })
    .select("*")
    .single();

  if (error) throw new BookingError(error.message, error.code);
  if (!data) throw new BookingError("The database did not return a booking.");
  return data;
}

/** Loads the durable entry QR payload for one of the signed-in customer's bookings. */
export async function getBookingQrToken(bookingId: string): Promise<string> {
  const { data, error } = await supabase.rpc("get_booking_qr_token", { _booking_id: bookingId });
  if (error) throw new BookingError(bookingQrErrorMessage(error), error.code);
  if (!data) throw new BookingError("The entry QR code is not available for this booking.");
  return data;
}

export function bookingQrErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/not paid and confirmed|has not been paid/i.test(message)) {
    return "This booking is not confirmed and paid, so an entry QR code is not available yet.";
  }
  if (/expired/i.test(message)) {
    return "This booking has expired. Entry is no longer available.";
  }
  if (/not valid for entry|cancelled|completed/i.test(message)) {
    return "This booking is no longer valid for entry.";
  }
  if (/not authenticated|jwt|session/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (message) return message;
  return "We couldn't load the entry QR code. Please try again.";
}

export function bookingErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/already booked|overlap|conflict/i.test(message)) {
    return "That space was just booked for the selected time. Refresh availability and choose another space or time.";
  }
  if (/not available|not found/i.test(message)) {
    return "This parking space is no longer available. Refresh availability and try again.";
  }
  if (/start time must be in the future/i.test(message)) {
    return "The start time has passed. Choose a new start time.";
  }
  if (/vehicle registration/i.test(message)) {
    return "Enter a valid vehicle registration number (6 to 15 letters and numbers).";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (message) return message;
  return "We couldn't complete the booking. Please try again.";
}

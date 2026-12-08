import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errorMessage";
import type { Database } from "@/integrations/supabase/types";

type Functions = Database["public"]["Functions"];

export type GuardStats = Functions["guard_dashboard_stats"]["Returns"][number];
export type GuardScanResult = Functions["inspect_booking_qr"]["Returns"][number];
export type GuardActionResult = Functions["verify_booking_qr"]["Returns"][number];
export type GuardActivityItem = Functions["guard_activity_feed"]["Returns"][number];

export const GUARD_STATS_KEY = "guard-stats";
export const GUARD_ACTIVITY_KEY = "guard-activity";

export const guardStatsQuery = (userId: string) =>
  queryOptions({
    queryKey: [GUARD_STATS_KEY, userId],
    enabled: Boolean(userId),
    refetchInterval: 30_000,
    queryFn: async (): Promise<GuardStats> => {
      const { data, error } = await supabase.rpc("guard_dashboard_stats");
      if (error) throw new Error(guardErrorMessage(error));
      return data?.[0] ?? { today_entries: 0, currently_parked: 0, today_exits: 0 };
    },
  });

export const guardActivityQuery = (userId: string, limit = 25) =>
  queryOptions({
    queryKey: [GUARD_ACTIVITY_KEY, userId, limit],
    enabled: Boolean(userId),
    refetchInterval: 30_000,
    queryFn: async (): Promise<GuardActivityItem[]> => {
      const { data, error } = await supabase.rpc("guard_activity_feed", { _limit: limit });
      if (error) throw new Error(guardErrorMessage(error));
      return data ?? [];
    },
  });

/** Validates a scanned/pasted token without changing any booking state. */
export async function inspectBookingQr(token: string): Promise<GuardScanResult> {
  const cleaned = token.trim();
  if (!cleaned) throw new Error("Scan or paste a SmartPark booking QR code first.");

  const { data, error } = await supabase.rpc("inspect_booking_qr", { _token: cleaned });
  if (error) throw new Error(guardErrorMessage(error));
  const result = data?.[0];
  if (!result) throw new Error("This QR code did not match any booking.");
  return result;
}

/** Records a confirmed ENTRY or EXIT action. The database enforces the transition. */
export async function verifyBookingQr(
  token: string,
  action: "ENTRY" | "EXIT",
): Promise<GuardActionResult> {
  const cleaned = token.trim();
  if (!cleaned) throw new Error("Scan or paste a SmartPark booking QR code first.");

  const { data, error } = await supabase.rpc("verify_booking_qr", {
    _token: cleaned,
    _action: action,
  });
  if (error) throw new Error(guardErrorMessage(error));
  const result = data?.[0];
  if (!result) throw new Error("The booking could not be updated.");
  return result;
}

export type GuardActivationResult = Functions["activate_guard_invite"]["Returns"][number];

/** Grants the signed-in user the guard role after an owner invitation. */
export async function activateGuardInvite(token: string): Promise<GuardActivationResult> {
  const cleaned = token.trim();
  if (!cleaned) throw new Error("This invitation link is missing its token.");

  const { data, error } = await supabase.rpc("activate_guard_invite", { _token: cleaned });
  if (error) throw new Error(guardActivationErrorMessage(error));
  const result = data?.[0];
  if (!result) throw new Error("The invitation could not be activated.");
  return result;
}

export function guardActivationErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  if (/log in with the invited email/i.test(message)) {
    return "Log in with the invited email address before activating guard access.";
  }
  if (/different email address/i.test(message)) {
    return "This invitation was sent to a different email address. Sign in with that address.";
  }
  if (/expired/i.test(message)) {
    return "This invitation has expired. Ask the owner to send a new one.";
  }
  if (/already been used|no longer active/i.test(message)) {
    return "This invitation has already been used or is no longer active.";
  }
  if (/invalid/i.test(message)) {
    return "This invitation link is invalid. Ask the owner for a new invitation.";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Log in before activating guard access.";
  }
  if (message) return message;
  return "We couldn't activate guard access. Please try again.";
}

export function guardErrorMessage(error: unknown): string {
  const message = errorMessage(error);

  if (/guard access required|only guards|not authorized/i.test(message)) {
    return "Guard access is required. Ask an owner to invite you as a guard.";
  }
  if (/not a valid smartpark booking qr|tampered|no longer valid/i.test(message)) {
    return "This is not a valid SmartPark booking QR code, or the code has changed.";
  }
  if (/entry has already been recorded/i.test(message)) {
    return "Entry has already been recorded for this booking.";
  }
  if (/exit has already been recorded/i.test(message)) {
    return "Exit has already been recorded for this booking.";
  }
  if (/no entry has been recorded/i.test(message)) {
    return "No entry has been recorded yet, so exit cannot be recorded.";
  }
  if (/not paid and confirmed/i.test(message)) {
    return "This booking is not paid and confirmed. Entry is not allowed.";
  }
  if (/entry is not open yet/i.test(message)) {
    return "Entry is not open yet. It opens 30 minutes before the booking starts.";
  }
  if (/has expired/i.test(message)) {
    return "This booking has expired and entry is no longer allowed.";
  }
  if (/booking not found/i.test(message)) {
    return "This booking no longer exists.";
  }
  if (/invalid guard action/i.test(message)) {
    return "Choose whether to record entry or exit.";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (/permission denied|row-level security/i.test(message)) {
    return "You do not have permission to verify this booking.";
  }
  if (message) return message;
  return "We couldn't verify this booking. Please try again.";
}

/** Booking reference shown by the guard UIs, matching the database projection. */
export function guardBookingReference(bookingId: string): string {
  return bookingId.replace(/-/g, "").slice(0, 8).toUpperCase();
}

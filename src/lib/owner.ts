import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isUuid } from "@/lib/listings";
import { AMENITIES, PRICE_UNITS, VEHICLE_TYPES } from "@/lib/types";
import type { Listing, ListingStatus, PriceUnit, Space, VehicleType } from "@/lib/types";

export type ListingFormValues = {
  title: string;
  description: string;
  address: string;
  city: string;
  latitude: string;
  longitude: string;
  vehicleType: VehicleType;
  price: string;
  priceUnit: PriceUnit;
  capacity: string;
  amenities: string[];
  images: string[];
};

export type ListingFieldErrors = Partial<
  Record<
    | "title"
    | "description"
    | "address"
    | "city"
    | "latitude"
    | "longitude"
    | "vehicleType"
    | "price"
    | "priceUnit"
    | "capacity"
    | "images",
    string
  >
>;

export type ListingInput = {
  title: string;
  description: string;
  address: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  vehicleType: VehicleType;
  price: number;
  priceUnit: PriceUnit;
  capacity: number;
  amenities: string[];
  images: string[];
};

export class OwnerError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "OwnerError";
    this.code = code;
  }
}

const MAX_PRICE = 99_999_999.99;
const MAX_CAPACITY = 10_000;

export const LISTING_STATUS_LABEL: Record<ListingStatus, string> = {
  PENDING: "Pending",
  APPROVED: "Published",
  REJECTED: "Rejected",
  INACTIVE: "Inactive",
};

export const SPACE_STATUS_LABEL: Record<Space["status"], string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
};

export function emptyListingFormValues(): ListingFormValues {
  return {
    title: "",
    description: "",
    address: "",
    city: "",
    latitude: "",
    longitude: "",
    vehicleType: "CAR",
    price: "",
    priceUnit: "HOUR",
    capacity: "1",
    amenities: [],
    images: [],
  };
}

export function listingToFormValues(listing: Listing): ListingFormValues {
  return {
    title: listing.title,
    description: listing.description,
    address: listing.address,
    city: listing.city,
    latitude: listing.latitude === null ? "" : String(listing.latitude),
    longitude: listing.longitude === null ? "" : String(listing.longitude),
    vehicleType: listing.vehicle_type,
    price: String(listing.price),
    priceUnit: listing.price_unit,
    capacity: String(listing.capacity),
    amenities: [...listing.amenities],
    images: [...listing.images],
  };
}

/** Mirrors the listing table constraints plus the app-only capacity/space consistency rule. */
export function validateListingForm(
  values: ListingFormValues,
  context: { existingSpaceCount?: number | undefined } = {},
): ListingFieldErrors {
  const errors: ListingFieldErrors = {};

  const title = values.title.trim();
  if (!title) errors.title = "Enter a listing title.";
  else if (title.length > 200) errors.title = "Keep the title to 200 characters or fewer.";

  if (values.description.trim().length > 4_000) {
    errors.description = "Keep the description to 4,000 characters or fewer.";
  }

  const address = values.address.trim();
  if (!address) errors.address = "Enter the street address.";
  else if (address.length > 300) errors.address = "Keep the address to 300 characters or fewer.";

  const city = values.city.trim();
  if (!city) errors.city = "Enter the city.";
  else if (city.length > 120) errors.city = "Keep the city to 120 characters or fewer.";

  if (!VEHICLE_TYPES.includes(values.vehicleType)) {
    errors.vehicleType = "Choose a valid vehicle type.";
  }

  const priceText = values.price.trim();
  if (!priceText) {
    errors.price = "Enter a price.";
  } else if (!/^\d+(\.\d{1,2})?$/.test(priceText)) {
    errors.price = "Use a positive number with at most 2 decimal places.";
  } else {
    const price = Number(priceText);
    if (!Number.isFinite(price) || price < 0) errors.price = "Price cannot be negative.";
    else if (price > MAX_PRICE) errors.price = "Price must be 99,999,999.99 or less.";
  }

  if (!PRICE_UNITS.includes(values.priceUnit)) {
    errors.priceUnit = "Choose a valid pricing unit.";
  }

  const capacityText = values.capacity.trim();
  if (!capacityText) {
    errors.capacity = "Enter the number of spaces.";
  } else if (!/^\d+$/.test(capacityText)) {
    errors.capacity = "Capacity must be a whole number.";
  } else {
    const capacity = Number(capacityText);
    if (capacity < 1) errors.capacity = "Capacity must be at least 1.";
    else if (capacity > MAX_CAPACITY) errors.capacity = `Capacity must be ${MAX_CAPACITY} or less.`;
    else if (context.existingSpaceCount !== undefined && capacity < context.existingSpaceCount) {
      errors.capacity = `Capacity cannot be lower than the ${context.existingSpaceCount} space${context.existingSpaceCount === 1 ? "" : "s"} already created.`;
    }
  }

  const latitudeText = values.latitude.trim();
  if (latitudeText) {
    const latitude = Number(latitudeText);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      errors.latitude = "Latitude must be between -90 and 90.";
    }
  }

  const longitudeText = values.longitude.trim();
  if (longitudeText) {
    const longitude = Number(longitudeText);
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      errors.longitude = "Longitude must be between -180 and 180.";
    }
  }

  return errors;
}

export function toListingInput(values: ListingFormValues): ListingInput {
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    address: values.address.trim(),
    city: values.city.trim(),
    latitude: values.latitude.trim() ? Number(values.latitude) : null,
    longitude: values.longitude.trim() ? Number(values.longitude) : null,
    vehicleType: values.vehicleType,
    price: Number(values.price),
    priceUnit: values.priceUnit,
    capacity: Number(values.capacity),
    amenities: values.amenities.filter((amenity) => (AMENITIES as readonly string[]).includes(amenity)),
    images: [...values.images],
  };
}

function assertValidListing(
  values: ListingFormValues,
  context: { existingSpaceCount?: number | undefined } = {},
) {
  const errors = validateListingForm(values, context);
  const firstError = Object.values(errors)[0];
  if (firstError) throw new OwnerError(firstError, "VALIDATION");
}

function listingPayload(input: ListingInput) {
  return {
    title: input.title,
    description: input.description,
    address: input.address,
    city: input.city,
    latitude: input.latitude,
    longitude: input.longitude,
    vehicle_type: input.vehicleType,
    price: input.price,
    price_unit: input.priceUnit,
    capacity: input.capacity,
    amenities: input.amenities,
    images: input.images,
  };
}

export function ownerErrorMessage(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const message = error instanceof Error ? error.message : "";

  if (code === "42501" || /row-level security|permission denied|not authorized/i.test(message)) {
    return "You can only manage your own listings and spaces.";
  }
  if (code === "23505" || /duplicate key|already exists/i.test(message)) {
    return "That space number is already used for this listing.";
  }
  if (code === "23514" || /violates check constraint/i.test(message)) {
    return "The database rejected these values. Check the price and capacity and try again.";
  }
  if (
    /only admins? can approve or reject|only an administrator can approve or reject/i.test(message)
  ) {
    return "This listing couldn't be published. Please try again.";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (code === "PGRST116" || /no rows|0 rows|JSON object requested/i.test(message)) {
    return "This listing or space wasn't found, or you don't have permission to manage it.";
  }
  if (message) return message;
  return "We couldn't save your changes. Please try again.";
}

export type ListingStatusAction = { status: "APPROVED" | "INACTIVE"; label: string };

/** Owners can publish or deactivate their own listings; admin approval is not required. */
export function listingStatusActions(status: ListingStatus): ListingStatusAction[] {
  if (status === "APPROVED") {
    return [{ status: "INACTIVE", label: "Deactivate listing" }];
  }
  return [{ status: "APPROVED", label: "Publish listing" }];
}

export const ownerListingsQuery = (ownerId: string) =>
  queryOptions({
    queryKey: ["owner-listings", ownerId],
    enabled: Boolean(ownerId),
    queryFn: async (): Promise<Listing[]> => {
      const { data, error } = await supabase
        .from("parking_listings")
        .select("*")
        .eq("owner_id", ownerId)
        .order("created_at", { ascending: false });
      if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
      return data ?? [];
    },
  });

export const ownerListingQuery = (ownerId: string, listingId: string) =>
  queryOptions({
    queryKey: ["owner-listing", ownerId, listingId],
    enabled: Boolean(ownerId && listingId),
    queryFn: async (): Promise<Listing | null> => {
      if (!isUuid(listingId)) return null;
      const { data, error } = await supabase
        .from("parking_listings")
        .select("*")
        .eq("id", listingId)
        .eq("owner_id", ownerId)
        .maybeSingle();
      if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
      return data;
    },
  });

export const ownerSpacesQuery = (listingIds: string[]) =>
  queryOptions({
    queryKey: ["owner-spaces", [...listingIds].sort()],
    enabled: listingIds.length > 0,
    queryFn: async (): Promise<Space[]> => {
      if (listingIds.length === 0) return [];
      const { data, error } = await supabase
        .from("parking_spaces")
        .select("*")
        .in("listing_id", listingIds)
        .order("space_number", { ascending: true });
      if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
      return data ?? [];
    },
  });

export const listingSpacesQuery = (listingId: string) =>
  queryOptions({
    queryKey: ["owner-listing-spaces", listingId],
    enabled: Boolean(listingId),
    queryFn: async (): Promise<Space[]> => {
      const { data, error } = await supabase
        .from("parking_spaces")
        .select("*")
        .eq("listing_id", listingId)
        .order("space_number", { ascending: true });
      if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
      return data ?? [];
    },
  });

export async function createListing(ownerId: string, values: ListingFormValues): Promise<Listing> {
  assertValidListing(values);
  const { data, error } = await supabase
    .from("parking_listings")
    .insert({
      owner_id: ownerId,
      // Listings are published immediately; admin approval is no longer required.
      status: "APPROVED",
      ...listingPayload(toListingInput(values)),
    })
    .select("*")
    .single();

  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  if (!data) throw new OwnerError("The database did not return the saved listing.", "NO_ROW");
  return data;
}

export type UpdateListingInput = {
  ownerId: string;
  listingId: string;
  values: ListingFormValues;
  existingSpaceCount?: number | undefined;
};

export async function updateListing({
  ownerId,
  listingId,
  values,
  existingSpaceCount,
}: UpdateListingInput): Promise<Listing> {
  assertValidListing(values, { existingSpaceCount });
  const { data, error } = await supabase
    .from("parking_listings")
    // Status and owner_id are intentionally omitted so the database trigger keeps
    // the current status and the update policy enforces ownership.
    .update(listingPayload(toListingInput(values)))
    .eq("id", listingId)
    .eq("owner_id", ownerId)
    .select("*")
    .single();

  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  if (!data) throw new OwnerError("The database did not return the saved listing.", "NO_ROW");
  return data;
}

export type SetListingStatusInput = {
  ownerId: string;
  listingId: string;
  status: "APPROVED" | "INACTIVE";
};

export async function setListingStatus({ ownerId, listingId, status }: SetListingStatusInput): Promise<Listing> {
  if (status !== "APPROVED" && status !== "INACTIVE") {
    throw new OwnerError("Listings can only be published or deactivated.", "FORBIDDEN_STATUS");
  }

  const { data, error } = await supabase
    .from("parking_listings")
    .update({ status })
    .eq("id", listingId)
    .eq("owner_id", ownerId)
    .select("*")
    .single();

  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  if (!data) throw new OwnerError("The database did not return the updated listing.", "NO_ROW");
  return data;
}

export function validateSpaceNumber(spaceNumber: string, existingNumbers: string[]): string | null {
  const value = spaceNumber.trim();
  if (!value) return "Enter a space number.";
  if (value.length > 40) return "Keep the space number to 40 characters or fewer.";
  if (existingNumbers.some((existing) => existing.trim().toLowerCase() === value.toLowerCase())) {
    return "A space with that number already exists for this listing.";
  }
  return null;
}

async function countSpaces(listingId: string): Promise<number> {
  const { count, error } = await supabase
    .from("parking_spaces")
    .select("id", { count: "exact", head: true })
    .eq("listing_id", listingId);
  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  return count ?? 0;
}

export type CreateSpaceInput = {
  listingId: string;
  spaceNumber: string;
  capacity: number;
};

export async function createSpace({ listingId, spaceNumber, capacity }: CreateSpaceInput): Promise<Space> {
  const value = spaceNumber.trim();
  if (!value) throw new OwnerError("Enter a space number.", "VALIDATION");
  if (value.length > 40) throw new OwnerError("Keep the space number to 40 characters or fewer.", "VALIDATION");

  const existingCount = await countSpaces(listingId);
  if (existingCount >= capacity) {
    throw new OwnerError(
      `This listing has ${capacity} space${capacity === 1 ? "" : "s"}. Increase the listing capacity before adding another space.`,
      "CAPACITY_REACHED",
    );
  }

  const { data, error } = await supabase
    .from("parking_spaces")
    .insert({ listing_id: listingId, space_number: value, status: "ACTIVE" })
    .select("*")
    .single();

  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  if (!data) throw new OwnerError("The database did not return the new space.", "NO_ROW");
  return data;
}

export type RenameSpaceInput = { spaceId: string; spaceNumber: string };

export async function renameSpace({ spaceId, spaceNumber }: RenameSpaceInput): Promise<Space> {
  const value = spaceNumber.trim();
  if (!value) throw new OwnerError("Enter a space number.", "VALIDATION");
  if (value.length > 40) throw new OwnerError("Keep the space number to 40 characters or fewer.", "VALIDATION");

  const { data, error } = await supabase
    .from("parking_spaces")
    .update({ space_number: value })
    .eq("id", spaceId)
    .select("*")
    .single();

  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  if (!data) throw new OwnerError("The database did not return the updated space.", "NO_ROW");
  return data;
}

async function countBookings(spaceId: string, futureOnly: boolean): Promise<number> {
  let query = supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("space_id", spaceId);

  if (futureOnly) {
    query = query
      .in("status", ["PENDING", "CONFIRMED"])
      .gt("end_time", new Date().toISOString());
  }

  const { count, error } = await query;
  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  return count ?? 0;
}

export type SetSpaceStatusInput = { spaceId: string; status: Space["status"] };

export async function setSpaceStatus({ spaceId, status }: SetSpaceStatusInput): Promise<Space> {
  if (status === "INACTIVE") {
    const futureBookings = await countBookings(spaceId, true);
    if (futureBookings > 0) {
      throw new OwnerError(
        `This space has ${futureBookings} upcoming booking${futureBookings === 1 ? "" : "s"}. It cannot be deactivated until those bookings have ended or been cancelled.`,
        "SPACE_HAS_FUTURE_BOOKINGS",
      );
    }
  }

  const { data, error } = await supabase
    .from("parking_spaces")
    .update({ status })
    .eq("id", spaceId)
    .select("*")
    .single();

  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  if (!data) throw new OwnerError("The database did not return the updated space.", "NO_ROW");
  return data;
}

export async function deleteSpace(spaceId: string): Promise<void> {
  const bookings = await countBookings(spaceId, false);
  if (bookings > 0) {
    throw new OwnerError(
      `This space has ${bookings} booking record${bookings === 1 ? "" : "s"}. Deleting it would erase booking history, so deactivate it instead.`,
      "SPACE_HAS_BOOKINGS",
    );
  }

  const { data, error } = await supabase
    .from("parking_spaces")
    .delete()
    .eq("id", spaceId)
    .select("id")
    .maybeSingle();

  if (error) throw new OwnerError(ownerErrorMessage(error), error.code);
  if (!data) {
    throw new OwnerError("This space wasn't found, or you don't have permission to delete it.", "NO_ROW");
  }
}

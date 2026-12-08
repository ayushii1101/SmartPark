import type { LatLngLiteral } from "@/lib/google-maps";
import type { Listing } from "@/lib/types";

export const DEFAULT_MAP_CENTER: LatLngLiteral = { lat: 20.5937, lng: 78.9629 };
export const DEFAULT_MAP_ZOOM = 4;
export const LOCATION_MAP_ZOOM = 15;

export type CoordinateKind = "latitude" | "longitude";

function parseNumber(value: string | number | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Parses one coordinate and rejects values outside the valid latitude/longitude range. */
export function toCoordinate(
  value: string | number | null | undefined,
  kind: CoordinateKind,
): number | null {
  const parsed = parseNumber(value);
  if (parsed === null) return null;
  const limit = kind === "latitude" ? 90 : 180;
  return parsed >= -limit && parsed <= limit ? parsed : null;
}

export function coordinatesFromInputs(latitude: string, longitude: string): LatLngLiteral | null {
  const lat = toCoordinate(latitude, "latitude");
  const lng = toCoordinate(longitude, "longitude");
  return lat === null || lng === null ? null : { lat, lng };
}

/** Coordinates are optional in the database, so a missing side makes the pair unusable. */
export function listingCoordinates(
  listing: Pick<Listing, "latitude" | "longitude">,
): LatLngLiteral | null {
  const lat = toCoordinate(listing.latitude, "latitude");
  const lng = toCoordinate(listing.longitude, "longitude");
  return lat === null || lng === null ? null : { lat, lng };
}

/**
 * Splits listings into those that can be placed on a map. The original listing
 * array is never filtered, so list results keep listings without coordinates.
 */
export function listingsWithCoordinates<T extends Pick<Listing, "latitude" | "longitude">>(
  listings: T[],
): Array<{ listing: T; position: LatLngLiteral }> {
  const result: Array<{ listing: T; position: LatLngLiteral }> = [];
  for (const listing of listings) {
    const position = listingCoordinates(listing);
    if (position) result.push({ listing, position });
  }
  return result;
}

/** Trim a numeric coordinate for display in the existing text inputs. */
export function formatCoordinate(value: number): string {
  return String(Number(value.toFixed(6)));
}

export function directionsUrl(position: LatLngLiteral): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${position.lat},${position.lng}&travelmode=driving`;
}

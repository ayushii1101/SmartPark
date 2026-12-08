/**
 * Vehicle registration helpers shared by the booking form and the database
 * contract. The database normalizes with upper(btrim(...)) and requires
 * 6-15 letters/digits, so the client removes common separators first.
 */

export const VEHICLE_REGISTRATION_PLACEHOLDER = "e.g. RJ14AB1234";
export const VEHICLE_REGISTRATION_PATTERN = /^[A-Z0-9]{6,15}$/;

/** Uppercases and strips spaces, hyphens and other separators. */
export function normalizeVehicleRegistration(value: string | null | undefined): string {
  if (!value) return "";
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Returns a user-facing validation message, or null when the value is valid. */
export function validateVehicleRegistration(value: string | null | undefined): string | null {
  const normalized = normalizeVehicleRegistration(value);
  if (!normalized) return "Enter your vehicle registration number.";
  if (!VEHICLE_REGISTRATION_PATTERN.test(normalized)) {
    return "Enter a valid vehicle registration number (6 to 15 letters and numbers).";
  }
  return null;
}

/** Display helper that keeps legacy bookings (null registration) readable. */
export function vehicleRegistrationLabel(value: string | null | undefined): string {
  const normalized = normalizeVehicleRegistration(value);
  return normalized || "Not recorded";
}

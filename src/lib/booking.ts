import type { PriceUnit } from "@/lib/types";

/** Two ranges overlap when existing.start < new.end AND existing.end > new.start. Mirrors the DB trigger. */
export function rangesOverlap(
  existing: { start: Date; end: Date },
  next: { start: Date; end: Date },
): boolean {
  return existing.start < next.end && existing.end > next.start;
}

/** Number of billable units for a duration, always rounded up. Mirrors the DB trigger. */
export function billableUnits(start: Date, end: Date, unit: PriceUnit): number {
  const hours = (end.getTime() - start.getTime()) / 3_600_000;
  if (hours <= 0) return 0;
  if (unit === "HOUR") return Math.ceil(hours);
  if (unit === "DAY") return Math.ceil(hours / 24);
  return Math.ceil(hours / (24 * 30));
}

export function computeTotal(price: number, start: Date, end: Date, unit: PriceUnit): number {
  return Math.round(price * billableUnits(start, end, unit) * 100) / 100;
}

export function formatINR(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Bookings can be cancelled by the user while they are still actionable.
 *
 * Unpaid bookings keep the original pre-start rule. Paid bookings may be
 * cancelled after the session starts as well; the database then records a 50%
 * refund through the trusted refund flow instead of a plain status update.
 */
export function canCancel(
  status: string,
  start: Date,
  now = new Date(),
  options: { paid?: boolean; parkingStatus?: string | null } = {},
): boolean {
  if (status !== "PENDING" && status !== "CONFIRMED") return false;
  if (options.parkingStatus === "EXITED") return false;
  if (options.paid) return true;
  return start > now;
}

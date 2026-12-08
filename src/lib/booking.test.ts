import { describe, expect, it } from "vitest";
import { billableUnits, canCancel, computeTotal, rangesOverlap } from "./booking";

const d = (s: string) => new Date(s);

describe("rangesOverlap", () => {
  it("detects overlapping reservations", () => {
    expect(
      rangesOverlap(
        { start: d("2026-01-01T10:00Z"), end: d("2026-01-01T12:00Z") },
        { start: d("2026-01-01T11:00Z"), end: d("2026-01-01T13:00Z") },
      ),
    ).toBe(true);
  });
  it("allows back-to-back reservations", () => {
    expect(
      rangesOverlap(
        { start: d("2026-01-01T10:00Z"), end: d("2026-01-01T12:00Z") },
        { start: d("2026-01-01T12:00Z"), end: d("2026-01-01T14:00Z") },
      ),
    ).toBe(false);
  });
});

describe("pricing", () => {
  it("rounds partial hours up", () => {
    expect(billableUnits(d("2026-01-01T10:00Z"), d("2026-01-01T11:30Z"), "HOUR")).toBe(2);
  });
  it("charges 2 days for 25 hours on daily pricing", () => {
    expect(computeTotal(300, d("2026-01-01T00:00Z"), d("2026-01-02T01:00Z"), "DAY")).toBe(600);
  });
});

describe("canCancel", () => {
  const now = d("2026-01-01T09:00Z");
  it("allows cancelling a confirmed future booking", () => {
    expect(canCancel("CONFIRMED", d("2026-01-01T10:00Z"), now)).toBe(true);
  });
  it("blocks cancelling an unpaid booking that already started", () => {
    expect(canCancel("CONFIRMED", d("2026-01-01T08:00Z"), now)).toBe(false);
  });
  it("allows cancelling a paid booking after the session has started", () => {
    expect(canCancel("CONFIRMED", d("2026-01-01T08:00Z"), now, { paid: true })).toBe(true);
    expect(canCancel("CONFIRMED", d("2026-01-01T10:00Z"), now, { paid: true })).toBe(true);
  });
  it("never allows cancelling a booking whose vehicle has exited", () => {
    expect(
      canCancel("CONFIRMED", d("2026-01-01T08:00Z"), now, { paid: true, parkingStatus: "EXITED" }),
    ).toBe(false);
    expect(
      canCancel("CONFIRMED", d("2026-01-01T10:00Z"), now, { paid: true, parkingStatus: "EXITED" }),
    ).toBe(false);
  });
  it("blocks bookings that are no longer active", () => {
    expect(canCancel("CANCELLED", d("2026-01-01T10:00Z"), now, { paid: true })).toBe(false);
    expect(canCancel("COMPLETED", d("2026-01-01T10:00Z"), now, { paid: true })).toBe(false);
  });
});

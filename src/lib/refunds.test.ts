import { beforeEach, describe, expect, it, vi } from "vitest";

const supabaseMock = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));

import {
  calculateRefundAmountPaise,
  estimateRefundForDisplay,
  refundErrorMessage,
  refundPercentageFor,
  refundSessionStart,
  refundStatusLabel,
  refundStatusMessage,
} from "./refunds";

beforeEach(() => {
  supabaseMock.from.mockReset();
  supabaseMock.rpc.mockReset();
});

describe("refund policy percentage", () => {
  it("refunds 100% before the session starts and 50% after", () => {
    expect(refundPercentageFor(false)).toBe(100);
    expect(refundPercentageFor(true)).toBe(50);
  });
});

describe("calculateRefundAmountPaise", () => {
  it("returns integer paise for full and partial refunds", () => {
    expect(calculateRefundAmountPaise(11000, 100)).toBe(11000);
    expect(calculateRefundAmountPaise(11000, 50)).toBe(5500);
    expect(calculateRefundAmountPaise(10999, 100)).toBe(10999);
  });

  it("rounds half-paise amounts to the nearest paisa", () => {
    expect(calculateRefundAmountPaise(5555, 50)).toBe(2778);
    expect(calculateRefundAmountPaise(5554, 50)).toBe(2777);
  });

  it("never produces a refund for invalid inputs", () => {
    expect(calculateRefundAmountPaise(0, 100)).toBe(0);
    expect(calculateRefundAmountPaise(-100, 100)).toBe(0);
    expect(calculateRefundAmountPaise(Number.NaN, 100)).toBe(0);
    expect(calculateRefundAmountPaise(10000, 0)).toBe(0);
    expect(calculateRefundAmountPaise(10000, 101)).toBe(0);
    expect(calculateRefundAmountPaise(10000, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("refundSessionStart", () => {
  it("uses the Guard entry time as the authoritative start", () => {
    const start = refundSessionStart({
      entry_verified_at: "2026-01-01T10:30:00Z",
      start_time: "2026-01-01T10:00:00Z",
    });
    expect(start.toISOString()).toBe("2026-01-01T10:30:00.000Z");
  });

  it("falls back to the scheduled start when entry has not happened", () => {
    const start = refundSessionStart({
      entry_verified_at: null,
      start_time: "2026-01-01T10:00:00Z",
    });
    expect(start.toISOString()).toBe("2026-01-01T10:00:00.000Z");
  });
});

describe("estimateRefundForDisplay", () => {
  const now = new Date("2026-01-01T09:00:00Z");

  it("estimates a full refund before the session starts", () => {
    const estimate = estimateRefundForDisplay(
      {
        amount_paid_paise: 11000,
        entry_verified_at: null,
        start_time: "2026-01-01T10:00:00Z",
      },
      now,
    );
    expect(estimate.sessionStarted).toBe(false);
    expect(estimate.percentage).toBe(100);
    expect(estimate.expectedPaise).toBe(11000);
  });

  it("estimates a 50% refund once the session has started", () => {
    const estimate = estimateRefundForDisplay(
      {
        amount_paid_paise: 11000,
        entry_verified_at: null,
        start_time: "2026-01-01T08:00:00Z",
      },
      now,
    );
    expect(estimate.sessionStarted).toBe(true);
    expect(estimate.percentage).toBe(50);
    expect(estimate.expectedPaise).toBe(5500);
  });

  it("treats Guard entry as started even before the scheduled start", () => {
    const estimate = estimateRefundForDisplay(
      {
        amount_paid_paise: 11000,
        entry_verified_at: "2026-01-01T08:30:00Z",
        start_time: "2026-01-01T10:00:00Z",
      },
      now,
    );
    expect(estimate.sessionStarted).toBe(true);
    expect(estimate.percentage).toBe(50);
  });

  it("treats a missing captured amount as zero", () => {
    const estimate = estimateRefundForDisplay(
      {
        amount_paid_paise: null,
        entry_verified_at: null,
        start_time: "2026-01-01T10:00:00Z",
      },
      now,
    );
    expect(estimate.capturedPaise).toBe(0);
    expect(estimate.expectedPaise).toBe(0);
  });
});

describe("refundStatusLabel", () => {
  it("labels every refund status", () => {
    expect(refundStatusLabel("PENDING")).toBe("Refund pending");
    expect(refundStatusLabel("PROCESSING")).toBe("Refund processing");
    expect(refundStatusLabel("PROCESSED")).toBe("Refund processed");
    expect(refundStatusLabel("FAILED")).toBe("Refund failed");
  });

  it("handles missing and unknown statuses safely", () => {
    expect(refundStatusLabel(null)).toBe("No refund");
    expect(refundStatusLabel(undefined)).toBe("No refund");
    expect(refundStatusLabel("SOMETHING_ELSE")).toBe("SOMETHING_ELSE");
  });
});

describe("refundStatusMessage", () => {
  const base = {
    id: "r1",
    booking_id: "b1",
    amount_paise: 11000,
    refund_percentage: 100,
    status: "PENDING" as const,
    razorpay_refund_id: null,
    requested_at: "2026-01-01T09:00:00Z",
    processed_at: null,
    failed_at: null,
    failure_code: null,
    failure_reason: null,
    reconciliation_required: false,
    attempt_no: 1,
    created_at: "2026-01-01T09:00:00Z",
  };

  it("returns pending guidance while the refund is in flight", () => {
    expect(refundStatusMessage(base)).toMatch(/pending with Razorpay/i);
    expect(refundStatusMessage({ ...base, status: "PROCESSING" })).toMatch(/pending with Razorpay/i);
  });

  it("tells the customer support will reconcile a failed refund", () => {
    expect(refundStatusMessage({ ...base, status: "FAILED" })).toMatch(/support will reconcile/i);
  });

  it("returns no message for processed or missing refunds", () => {
    expect(refundStatusMessage({ ...base, status: "PROCESSED" })).toBeNull();
    expect(refundStatusMessage(null)).toBeNull();
    expect(refundStatusMessage(undefined)).toBeNull();
  });
});

describe("refundErrorMessage", () => {
  it("maps captured-payment failures", () => {
    expect(refundErrorMessage(new Error("Booking has no captured payment to refund"))).toBe(
      "This booking has no captured payment to refund.",
    );
  });

  it("maps duplicate refund requests", () => {
    expect(refundErrorMessage(new Error("A refund already exists for this booking"))).toMatch(
      /already exists/i,
    );
  });

  it("maps reconciliation/network failures", () => {
    expect(refundErrorMessage(new Error("Could not reach Razorpay to reconcile the refund"))).toMatch(
      /being reconciled/i,
    );
    expect(refundErrorMessage(new Error("network timeout"))).toMatch(/being reconciled/i);
  });

  it("maps authorization and session failures", () => {
    expect(refundErrorMessage(new Error("Admin access required"))).toMatch(/permission/i);
    expect(refundErrorMessage(new Error("Not authorized to access this booking"))).toMatch(
      /permission/i,
    );
    expect(refundErrorMessage(new Error("JWT expired"))).toMatch(/session has expired/i);
  });

  it("maps booking mismatch failures", () => {
    expect(refundErrorMessage(new Error("Refund does not belong to this booking"))).toMatch(
      /does not match/i,
    );
  });

  it("falls back to a generic message for unknown errors", () => {
    expect(refundErrorMessage(null)).toBe(
      "We couldn't complete the refund request. Please try again.",
    );
    expect(refundErrorMessage(new Error(""))).toBe(
      "We couldn't complete the refund request. Please try again.",
    );
    expect(refundErrorMessage(new Error("Some other database error"))).toBe(
      "Some other database error",
    );
  });
});

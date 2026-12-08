import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());
const fromMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (...args: any[]) => {
      const r = await rpcMock(...args);
      if (r && typeof r === "object" && "data" in r && "error" in r) return r;
      return { data: r ?? null, error: null };
    },
    from: (...args: any[]) => fromMock(...args),
  },
}));

function mockFrom(table: string, handlers: Record<string, any> = {}) {
  const h = handlers[table] ?? {};
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => h.maybeSingle ?? { data: null, error: null }),
    single: vi.fn(async () => h.single ?? { data: null, error: { message: "not found" } }),
  };
  return chain;
}

import {
  cancelBookingWithRefund,
  reconcileBookingRefund,
  retryBookingRefund,
} from "./refunds.server";

type AnyRecord = Record<string, any>;

const originalFetch = globalThis.fetch;

function booking(overrides: AnyRecord = {}): AnyRecord {
  return {
    id: "b1",
    user_id: "u1",
    status: "CONFIRMED",
    payment_status: "PAID",
    razorpay_payment_id: "pay_1",
    amount_paid_paise: 11000,
    start_time: "2026-01-01T10:00:00Z",
    end_time: "2026-01-01T12:00:00Z",
    entry_verified_at: null,
    ...overrides,
  };
}

function refundRow(overrides: AnyRecord = {}): AnyRecord {
  return {
    id: "r1",
    booking_id: "b1",
    status: "PENDING",
    amount_paise: 11000,
    refund_percentage: 100,
    razorpay_refund_id: null,
    reconciliation_required: false,
    attempt_no: 1,
    razorpay_payment_id: "pay_1",
    idempotency_key: "refund_init_b1",
    reason: "Customer cancelled booking",
    requested_by: "u1",
    ...overrides,
  };
}

function fetchJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  rpcMock.mockReset();
  fromMock.mockReset();
  process.env["RAZORPAY_KEY_ID"] = "rzp_test_key";
  process.env["RAZORPAY_KEY_SECRET"] = "test_secret";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("cancelBookingWithRefund authorization", () => {
  it("rejects a booking that belongs to another user", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking({ user_id: "other" }), error: null } } }),
    );

    await expect(
      cancelBookingWithRefund({ bookingId: "b1", userId: "u1" }),
    ).rejects.toThrow(/Not authorized/);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("rejects a missing booking", async () => {
    fromMock.mockImplementation(() => mockFrom("bookings", {}));
    await expect(
      cancelBookingWithRefund({ bookingId: "missing", userId: "u1" }),
    ).rejects.toThrow(/Booking not found/);
  });
});

describe("cancelBookingWithRefund unpaid bookings", () => {
  it("cancels an unpaid booking without creating a refund", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", {
        bookings: {
          maybeSingle: {
            data: booking({ payment_status: "REQUIRES_PAYMENT", razorpay_payment_id: null, amount_paid_paise: null }),
            error: null,
          },
        },
      }),
    );
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_without_refund") return { id: "b1", status: "CANCELLED" };
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(result).toEqual({ bookingId: "b1", bookingStatus: "CANCELLED", refund: null });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(rpcMock).toHaveBeenCalledWith(
      "cancel_booking_without_refund",
      expect.objectContaining({ _booking_id: "b1", _user_id: "u1", _requested_by: "u1" }),
    );
  });

  it("refuses to silently cancel a PAID booking with no captured payment", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", {
        bookings: {
          maybeSingle: {
            data: booking({ razorpay_payment_id: null, amount_paid_paise: 0 }),
            error: null,
          },
        },
      }),
    );

    await expect(
      cancelBookingWithRefund({ bookingId: "b1", userId: "u1" }),
    ).rejects.toThrow(/no captured payment/i);
  });
});

describe("cancelBookingWithRefund paid bookings", () => {
  it("creates a Razorpay refund with the server-calculated amount and deterministic idempotency", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    const fetchSpy = vi.fn(async () =>
      fetchJson({ id: "rfnd_1", payment_id: "pay_1", amount: 11000, status: "pending" }),
    );
    globalThis.fetch = fetchSpy as any;

    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") return refundRow();
      if (name === "record_booking_refund_razorpay") {
        return refundRow({ razorpay_refund_id: "rfnd_1", status: "PROCESSING" });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/payments/pay_1/refund");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Refund-Idempotency"]).toBe("refund_init_b1");
    expect((init.headers as Record<string, string>)["Authorization"]).toMatch(/^Basic /);
    expect(JSON.parse(String(init.body))).toMatchObject({
      amount: 11000,
      speed: "normal",
      notes: { booking_id: "b1", refund_id: "r1" },
    });

    expect(rpcMock).toHaveBeenCalledWith(
      "cancel_booking_and_create_refund",
      expect.objectContaining({
        _booking_id: "b1",
        _idempotency_key: "refund_init_b1",
        _requested_by: "u1",
      }),
    );
    expect(rpcMock).toHaveBeenCalledWith(
      "record_booking_refund_razorpay",
      expect.objectContaining({
        _refund_id: "r1",
        _razorpay_refund_id: "rfnd_1",
        _status: "PROCESSING",
      }),
    );
    expect(result.bookingStatus).toBe("CANCELLED");
    expect(result.refund).toMatchObject({
      id: "r1",
      status: "PROCESSING",
      amountPaise: 11000,
      refundPercentage: 100,
      razorpayRefundId: "rfnd_1",
    });
  });

  it("uses the 50% amount returned by the database for a started session", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", {
        bookings: {
          maybeSingle: {
            data: booking({ entry_verified_at: "2026-01-01T08:00:00Z" }),
            error: null,
          },
        },
      }),
    );
    const fetchSpy = vi.fn(async () =>
      fetchJson({ id: "rfnd_1", amount: 5500, status: "pending" }),
    );
    globalThis.fetch = fetchSpy as any;

    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") {
        return refundRow({ amount_paise: 5500, refund_percentage: 50 });
      }
      if (name === "record_booking_refund_razorpay") {
        return refundRow({ amount_paise: 5500, refund_percentage: 50, razorpay_refund_id: "rfnd_1", status: "PROCESSING" });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(JSON.parse(String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({
      amount: 5500,
    });
    expect(result.refund).toMatchObject({ amountPaise: 5500, refundPercentage: 50 });
  });

  it("returns an existing in-flight refund without replaying the Razorpay request", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") {
        return refundRow({ razorpay_refund_id: "rfnd_existing", status: "PROCESSING" });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.refund).toMatchObject({
      status: "PROCESSING",
      razorpayRefundId: "rfnd_existing",
    });
  });

  it("does not replay an ambiguous create that requires reconciliation", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") {
        return refundRow({ status: "PROCESSING", reconciliation_required: true });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.refund).toMatchObject({ reconciliationRequired: true });
  });
});

describe("cancelBookingWithRefund Razorpay outcomes", () => {
  it("marks a safe 4xx rejection as failed", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    globalThis.fetch = vi.fn(async () =>
      fetchJson({ error: { description: "Payment has already been fully refunded" } }, 400),
    ) as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") return refundRow();
      if (name === "mark_booking_refund_failed_safe") {
        return refundRow({ status: "FAILED", failure_reason: "Payment has already been fully refunded" });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(rpcMock).toHaveBeenCalledWith(
      "mark_booking_refund_failed_safe",
      expect.objectContaining({
        _refund_id: "r1",
        _failure_code: "razorpay_refund_rejected",
        _failure_reason: "Payment has already been fully refunded",
      }),
    );
    expect(result.refund?.status).toBe("FAILED");
  });

  it("treats a 5xx as ambiguous and requires reconciliation", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    globalThis.fetch = vi.fn(async () =>
      fetchJson({ error: { description: "server error" } }, 500),
    ) as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") return refundRow();
      if (name === "mark_booking_refund_reconciliation_required") {
        return refundRow({ status: "PROCESSING", reconciliation_required: true });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(rpcMock).toHaveBeenCalledWith(
      "mark_booking_refund_reconciliation_required",
      expect.objectContaining({ _failure_code: "razorpay_refund_create_unknown" }),
    );
    expect(result.refund?.reconciliationRequired).toBe(true);
  });

  it("treats a network failure as ambiguous", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    globalThis.fetch = vi.fn(async () => {
      throw new Error("network down");
    }) as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") return refundRow();
      if (name === "mark_booking_refund_reconciliation_required") {
        return refundRow({ status: "PROCESSING", reconciliation_required: true });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(rpcMock).toHaveBeenCalledWith(
      "mark_booking_refund_reconciliation_required",
      expect.objectContaining({ _failure_code: "razorpay_refund_create_unknown" }),
    );
    expect(result.refund?.reconciliationRequired).toBe(true);
  });

  it("treats a Razorpay timeout as ambiguous, never as a safe failure", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    globalThis.fetch = vi.fn(async () => {
      throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    }) as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") return refundRow();
      if (name === "mark_booking_refund_reconciliation_required") {
        return refundRow({ status: "PROCESSING", reconciliation_required: true });
      }
      return null;
    });

    await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(rpcMock).not.toHaveBeenCalledWith("mark_booking_refund_failed_safe", expect.anything());
    expect(rpcMock).toHaveBeenCalledWith(
      "mark_booking_refund_reconciliation_required",
      expect.objectContaining({ _failure_code: "razorpay_refund_create_unknown" }),
    );
  });

  it("treats a configured 409 as ambiguous rather than a safe failure", async () => {
    fromMock.mockImplementation(() =>
      mockFrom("bookings", { bookings: { maybeSingle: { data: booking(), error: null } } }),
    );
    globalThis.fetch = vi.fn(async () => fetchJson({ error: { description: "conflict" } }, 409)) as any;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "cancel_booking_and_create_refund") return refundRow();
      if (name === "mark_booking_refund_reconciliation_required") {
        return refundRow({ status: "PROCESSING", reconciliation_required: true });
      }
      return null;
    });

    const result = await cancelBookingWithRefund({ bookingId: "b1", userId: "u1" });

    expect(rpcMock).toHaveBeenCalledWith(
      "mark_booking_refund_reconciliation_required",
      expect.objectContaining({ _failure_code: "razorpay_refund_create_unknown" }),
    );
    expect(result.refund?.reconciliationRequired).toBe(true);
  });
});

describe("retryBookingRefund", () => {
  it("rejects non-admin users before touching the refund", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "has_role") return false;
      return null;
    });

    await expect(
      retryBookingRefund({ refundId: "r1", adminId: "u1" }),
    ).rejects.toThrow(/Admin access required/);
    expect(fromMock).not.toHaveBeenCalled();
    expect(rpcMock).not.toHaveBeenCalledWith("create_booking_refund_retry", expect.anything());
  });

  it("creates a new attempt with the original server amount and a deterministic retry key", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "has_role") return true;
      if (name === "create_booking_refund_retry") {
        return refundRow({
          id: "r2",
          attempt_no: 2,
          idempotency_key: "refund_retry_r1",
          requested_by: "admin1",
        });
      }
      if (name === "record_booking_refund_razorpay") {
        return refundRow({
          id: "r2",
          attempt_no: 2,
          razorpay_refund_id: "rfnd_2",
          status: "PROCESSING",
        });
      }
      return null;
    });
    fromMock.mockImplementation(() =>
      mockFrom("booking_refunds", {
        booking_refunds: {
          maybeSingle: { data: refundRow({ status: "FAILED", failure_code: "x" }), error: null },
        },
      }),
    );
    const fetchSpy = vi.fn(async () =>
      fetchJson({ id: "rfnd_2", amount: 11000, status: "pending" }),
    );
    globalThis.fetch = fetchSpy as any;

    const result = await retryBookingRefund({ refundId: "r1", adminId: "admin1" });

    expect(rpcMock).toHaveBeenCalledWith("create_booking_refund_retry", {
      _refund_id: "r1",
      _requested_by: "admin1",
      _idempotency_key: "refund_retry_r1",
    });
    expect((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1]).toMatchObject({
      method: "POST",
    });
    expect(JSON.parse(String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({
      amount: 11000,
    });
    expect(result).toMatchObject({
      bookingId: "b1",
      id: "r2",
      attemptNo: 2,
      status: "PROCESSING",
      razorpayRefundId: "rfnd_2",
    });
  });

  it("rejects an unknown refund", async () => {
    rpcMock.mockImplementation(async (name: string) => (name === "has_role" ? true : null));
    fromMock.mockImplementation(() => mockFrom("booking_refunds", {}));

    await expect(
      retryBookingRefund({ refundId: "missing", adminId: "admin1" }),
    ).rejects.toThrow(/Refund not found/);
  });
});

describe("reconcileBookingRefund", () => {
  it("rejects non-admin users", async () => {
    rpcMock.mockImplementation(async (name: string) => (name === "has_role" ? false : null));

    await expect(
      reconcileBookingRefund({ refundId: "r1", adminId: "u1" }),
    ).rejects.toThrow(/Admin access required/);
  });

  it("reads the authoritative Razorpay status for a known refund (missed webhook)", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "has_role") return true;
      if (name === "apply_booking_refund_status") {
        return refundRow({ razorpay_refund_id: "rfnd_1", status: "PROCESSED", processed_at: "2026-01-02T00:00:00Z" });
      }
      return null;
    });
    fromMock.mockImplementation(() =>
      mockFrom("booking_refunds", {
        booking_refunds: {
          maybeSingle: {
            data: refundRow({ razorpay_refund_id: "rfnd_1", status: "PROCESSING" }),
            error: null,
          },
        },
      }),
    );
    const fetchSpy = vi.fn(async () =>
      fetchJson({ id: "rfnd_1", amount: 11000, status: "processed" }),
    );
    globalThis.fetch = fetchSpy as any;

    const result = await reconcileBookingRefund({ refundId: "r1", adminId: "admin1" });

    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/refunds/rfnd_1");
    expect(init.method).toBe("GET");
    expect(rpcMock).toHaveBeenCalledWith(
      "apply_booking_refund_status",
      expect.objectContaining({
        _razorpay_refund_id: "rfnd_1",
        _status: "PROCESSED",
        _amount_paise: 11000,
        _source: "RECONCILIATION",
        _event_id: null,
      }),
    );
    expect(result).toMatchObject({ status: "PROCESSED", bookingId: "b1" });
  });

  it("refuses to reconcile a failed refund that must be retried", async () => {
    rpcMock.mockImplementation(async (name: string) => (name === "has_role" ? true : null));
    fromMock.mockImplementation(() =>
      mockFrom("booking_refunds", {
        booking_refunds: {
          maybeSingle: { data: refundRow({ status: "FAILED" }), error: null },
        },
      }),
    );

    await expect(
      reconcileBookingRefund({ refundId: "r1", adminId: "admin1" }),
    ).rejects.toThrow(/retried, not reconciled/);
  });

  it("replays the same idempotent create for an ambiguous outcome", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "has_role") return true;
      if (name === "record_booking_refund_razorpay") {
        return refundRow({ razorpay_refund_id: "rfnd_9", status: "PROCESSING" });
      }
      return null;
    });
    fromMock.mockImplementation(() =>
      mockFrom("booking_refunds", {
        booking_refunds: {
          maybeSingle: {
            data: refundRow({ status: "PROCESSING", reconciliation_required: true }),
            error: null,
          },
        },
      }),
    );
    const fetchSpy = vi.fn(async () => fetchJson({ id: "rfnd_9", amount: 11000, status: "pending" }));
    globalThis.fetch = fetchSpy as any;

    const result = await reconcileBookingRefund({ refundId: "r1", adminId: "admin1" });

    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/payments/pay_1/refund");
    expect((init.headers as Record<string, string>)["X-Refund-Idempotency"]).toBe("refund_init_b1");
    expect(result).toMatchObject({ status: "PROCESSING", razorpayRefundId: "rfnd_9" });
  });

  it("rejects a refund that needs no reconciliation", async () => {
    rpcMock.mockImplementation(async (name: string) => (name === "has_role" ? true : null));
    fromMock.mockImplementation(() =>
      mockFrom("booking_refunds", {
        booking_refunds: {
          maybeSingle: { data: refundRow({ status: "PROCESSED" }), error: null },
        },
      }),
    );

    await expect(
      reconcileBookingRefund({ refundId: "r1", adminId: "admin1" }),
    ).rejects.toThrow(/does not require reconciliation/);
  });
});

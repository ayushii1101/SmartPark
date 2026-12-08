import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";

const rpcMock = vi.hoisted(() => vi.fn());
const fromMock = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (...args: any[]) => { const r = await rpcMock(...args); if (r && typeof r === "object" && "data" in r && "error" in r) return r; return { data: r ?? null, error: null }; },
    from: (...args: any[]) => fromMock(...args),
  },
}));

function mockFrom(table: string, handlers: Record<string, any>) {
  const h = handlers[table] || {};
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    update: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => h.maybeSingle ?? { data: null, error: null }),
    single: vi.fn(async () => h.single ?? { data: null, error: { message: "not found" } }),
    then: (resolve: any, reject: any) => Promise.resolve(h.result ?? { data: null, error: null }).then(resolve, reject),
  };
  return chain;
}

import {
  computePayableFromRentPaise,
  derivePaymentUiState,
  verifyRazorpayPaymentSignature,
  verifyAndConfirmPayment,
  processRazorpayWebhookEvent,
  createOrReusePaymentOrder,
} from "./payments.server";

const bookingBase = {
  id: "b1",
  user_id: "u1",
  status: "PENDING",
  payment_status: "REQUIRES_PAYMENT",
  total_price: 500,
  rent_amount_paise: 50000,
  platform_fee_paise: 5000,
  total_payable_paise: 55000,
  razorpay_order_id: "order_1",
  razorpay_payment_id: null,
  amount_paid_paise: null,
  payment_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  paid_at: null,
  updated_at: new Date().toISOString(),
};

beforeEach(() => {
  rpcMock.mockReset();
  fromMock.mockReset();
  process.env["RAZORPAY_KEY_ID"] = "rzp_test_key";
  process.env["RAZORPAY_KEY_SECRET"] = "test_secret";
  process.env["RAZORPAY_WEBHOOK_SECRET"] = "whsec_test";
});

describe("payment amount helpers", () => {
  it("computes 10% platform fee on rent with integer paise", () => {
    expect(computePayableFromRentPaise(50000)).toEqual({
      rentAmountPaise: 50000,
      platformFeePaise: 5000,
      totalPayablePaise: 55000,
    });
  });
});

describe("signature verification", () => {
  it("accepts valid signature and rejects invalid signature", () => {
    const payload = "order_1|pay_1";
    const sig = crypto.createHmac("sha256", "test_secret").update(payload).digest("hex");
    expect(verifyRazorpayPaymentSignature({ razorpayOrderId: "order_1", razorpayPaymentId: "pay_1", razorpaySignature: sig })).toBe(true);
    expect(verifyRazorpayPaymentSignature({ razorpayOrderId: "order_1", razorpayPaymentId: "pay_1", razorpaySignature: "bad" })).toBe(false);
  });
});

describe("verifyAndConfirmPayment", () => {
  it("rejects wrong user ownership", async () => {
    fromMock.mockImplementation((table: string) => mockFrom(table, { bookings: { single: { data: bookingBase, error: null } } }));
    await expect(verifyAndConfirmPayment({
      bookingId: "b1", userId: "other", razorpayOrderId: "order_1", razorpayPaymentId: "pay_1", razorpaySignature: "x",
    })).rejects.toThrow(/Not authorized/);
  });

  it("rejects incorrect amount/order mismatch and requires valid signature", async () => {
    fromMock.mockImplementation((table: string) => mockFrom(table, { bookings: { single: { data: bookingBase, error: null } } }));
    const badSig = "deadbeef";
    await expect(verifyAndConfirmPayment({
      bookingId: "b1", userId: "u1", razorpayOrderId: "order_1", razorpayPaymentId: "pay_1", razorpaySignature: badSig,
    })).rejects.toThrow(/Invalid payment signature/);

    const sig = crypto.createHmac("sha256", "test_secret").update("order_wrong|pay_1").digest("hex");
    await expect(verifyAndConfirmPayment({
      bookingId: "b1", userId: "u1", razorpayOrderId: "order_wrong", razorpayPaymentId: "pay_1", razorpaySignature: sig,
    })).rejects.toThrow(/does not match booking/);
  });

  it("is idempotent for duplicate verification of same confirmed payment", async () => {
    const paid = { ...bookingBase, status: "CONFIRMED", payment_status: "PAID", razorpay_payment_id: "pay_1", amount_paid_paise: 55000 };
    fromMock.mockImplementation((table: string) => mockFrom(table, { bookings: { single: { data: paid, error: null } } }));
    const sig = crypto.createHmac("sha256", "test_secret").update("order_1|pay_1").digest("hex");
    const res = await verifyAndConfirmPayment({
      bookingId: "b1", userId: "u1", razorpayOrderId: "order_1", razorpayPaymentId: "pay_1", razorpaySignature: sig,
    });
    expect(res.uiState).toBe("paid");
    expect(rpcMock).not.toHaveBeenCalled();
  });
});

describe("processRazorpayWebhookEvent", () => {
  it("is idempotent for duplicate processed event", async () => {
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "PROCESSED" };
      return null;
    });
    const result = await processRazorpayWebhookEvent({
      eventId: "evt_1", eventType: "payment.captured",
      event: { payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 55000, currency: "INR", notes: { booking_id: "b1" } } } } },
      rawBody: "{}",
    });
    expect(result.status).toBe("duplicate");
  });

  it("marks retryable on transient confirm failure and terminal on expired capture", async () => {
    fromMock.mockImplementation((table: string) => mockFrom(table, {
      bookings: { maybeSingle: { data: bookingBase, error: null } },
      payment_events: { maybeSingle: { data: { status: "PROCESSING" }, error: null } },
    }));
    let confirmCalls = 0;
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "confirm_booking_payment") {
        confirmCalls++;
        if (confirmCalls === 1) throw new Error("temporary db error");
        throw new Error("Payment window has expired");
      }
      return { status: "ok" };
    });

    const retry = await processRazorpayWebhookEvent({
      eventId: "evt_retry", eventType: "payment.captured",
      event: { payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 55000, currency: "INR", notes: { booking_id: "b1" } } } } },
      rawBody: "{}",
    });
    expect(retry.status).toBe("retryable");

    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "confirm_booking_payment") throw new Error("Payment window has expired");
      return { status: "ok" };
    });
    const terminal = await processRazorpayWebhookEvent({
      eventId: "evt_exp", eventType: "payment.captured",
      event: { payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 55000, currency: "INR", notes: { booking_id: "b1" } } } } },
      rawBody: "{}",
    });
    expect(terminal.status).toBe("terminal");
    expect(terminal.detail).toBe("captured_after_expiry");
  });
});

describe("createOrReusePaymentOrder", () => {
  it("returns reconciliation_required when active reconciliation attempt exists", async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === "bookings") return mockFrom(table, { bookings: { single: { data: bookingBase, error: null } } });
      if ((table as string).includes("payment_attempts")) return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: vi.fn(async () => ({ data: null, error: null })) })),
            in: vi.fn(() => ({ order: vi.fn(() => ({ limit: vi.fn(async () => ({ data: [{ id: "a1", status: "REQUIRES_RECONCILIATION" }], error: null })) })) })),
          })),
        })),
      } as any;
      return mockFrom(table, {});
    });
    const res = await createOrReusePaymentOrder("b1", "u1");
    expect(res.kind).toBe("reconciliation_required");
  });
});

describe("UI/payment state derivation", () => {
  it("maps booking payment states to UI states", () => {
    expect(derivePaymentUiState({ ...bookingBase, status: "CONFIRMED", payment_status: "PAID" } as any)).toBe("paid");
    expect(derivePaymentUiState({ ...bookingBase, payment_status: "FAILED", payment_expires_at: new Date(Date.now()+60000).toISOString() } as any)).toBe("failed");
    expect(derivePaymentUiState({ ...bookingBase, payment_status: "FAILED", payment_expires_at: new Date(Date.now()-60000).toISOString() } as any)).toBe("expired");
  });
});



function refundWebhook(
  eventType: string,
  refund: Record<string, unknown> = {},
  currency = "INR",
) {
  return {
    eventId: `evt_${eventType.replace(/\./g, "_")}`,
    eventType,
    event: {
      payload: {
        refund: {
          entity: {
            id: "rfnd_1",
            payment_id: "pay_1",
            amount: 11000,
            currency,
            ...refund,
          },
        },
      },
    },
    rawBody: "{}",
  };
}

function mockRefundLookup() {
  fromMock.mockImplementation((table: string) =>
    mockFrom(table, {
      booking_refunds: { booking_refunds: { maybeSingle: { data: { booking_id: "b1" }, error: null } } },
    }),
  );
}

describe("refund webhooks", () => {
  it("treats refund.created as PROCESSING, not success", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "apply_booking_refund_status") return { status: "PROCESSING" };
      return { status: "ok" };
    });

    const result = await processRazorpayWebhookEvent(
      refundWebhook("refund.created", { status: "pending" }),
    );

    expect(result).toEqual({ status: "processed", detail: "refund_refund.created" });
    expect(rpcMock).toHaveBeenCalledWith(
      "apply_booking_refund_status",
      expect.objectContaining({
        _razorpay_refund_id: "rfnd_1",
        _status: "PROCESSING",
        _amount_paise: 11000,
        _source: "WEBHOOK",
        _event_id: "evt_refund_created",
      }),
    );
  });

  it("applies refund.processed as the terminal PROCESSED state", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "apply_booking_refund_status") return { status: "PROCESSED" };
      return { status: "ok" };
    });

    const result = await processRazorpayWebhookEvent(
      refundWebhook("refund.processed", { status: "processed" }),
    );

    expect(result).toEqual({ status: "processed", detail: "refund_refund.processed" });
    expect(rpcMock).toHaveBeenCalledWith(
      "apply_booking_refund_status",
      expect.objectContaining({ _status: "PROCESSED" }),
    );
  });

  it("applies refund.failed with the Razorpay failure reason", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "apply_booking_refund_status") return { status: "FAILED" };
      return { status: "ok" };
    });

    const result = await processRazorpayWebhookEvent(
      refundWebhook("refund.failed", { status: "failed", failure_reason: "Bank declined" }),
    );

    expect(result.status).toBe("processed");
    expect(rpcMock).toHaveBeenCalledWith(
      "apply_booking_refund_status",
      expect.objectContaining({
        _status: "FAILED",
        _failure_code: "razorpay_refund_failed",
        _failure_reason: "Bank declined",
      }),
    );
  });

  it("acknowledges a status-less refund.speed_changed as informational", async () => {
    mockRefundLookup();
    const apply = vi.fn();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "apply_booking_refund_status") {
        apply();
        return { status: "PROCESSING" };
      }
      return { status: "ok" };
    });

    const result = await processRazorpayWebhookEvent(refundWebhook("refund.speed_changed"));

    expect(result).toEqual({ status: "processed", detail: "refund_informational" });
    expect(apply).not.toHaveBeenCalled();
  });

  it("still applies an authoritative status carried by refund.speed_changed", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "apply_booking_refund_status") return { status: "PROCESSED" };
      return { status: "ok" };
    });

    const result = await processRazorpayWebhookEvent(
      refundWebhook("refund.speed_changed", { status: "processed" }),
    );

    expect(result.status).toBe("processed");
    expect(rpcMock).toHaveBeenCalledWith(
      "apply_booking_refund_status",
      expect.objectContaining({ _status: "PROCESSED" }),
    );
  });

  it("returns duplicate for an already-processed refund event", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "PROCESSED" };
      return null;
    });

    const result = await processRazorpayWebhookEvent(
      refundWebhook("refund.processed", { status: "processed" }),
    );

    expect(result).toEqual({ status: "duplicate", detail: "already_processed" });
    expect(rpcMock).not.toHaveBeenCalledWith("apply_booking_refund_status", expect.anything());
  });

  it("retries an unmatched refund, then escalates to terminal after 8 attempts", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "apply_booking_refund_status") throw new Error("Refund not found");
      return { status: "ok" };
    });

    const retry = await processRazorpayWebhookEvent(
      refundWebhook("refund.processed", { status: "processed" }),
    );
    expect(retry).toEqual({ status: "retryable", detail: "refund_not_found" });
    expect(rpcMock).toHaveBeenCalledWith(
      "mark_payment_event_retryable",
      expect.objectContaining({ _error_code: "refund_not_found" }),
    );

    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 8 };
      if (name === "apply_booking_refund_status") throw new Error("Refund not found");
      return { status: "ok" };
    });

    const terminal = await processRazorpayWebhookEvent(
      refundWebhook("refund.processed", { status: "processed" }),
    );
    expect(terminal).toEqual({ status: "terminal", detail: "refund_not_found_terminal" });
    expect(rpcMock).toHaveBeenCalledWith(
      "mark_payment_event_terminal",
      expect.objectContaining({ _error_code: "refund_not_found_terminal" }),
    );
  });

  it("marks an amount-mismatched refund webhook terminal", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "apply_booking_refund_status") {
        throw new Error("Refund amount does not match captured payment");
      }
      return { status: "ok" };
    });

    const result = await processRazorpayWebhookEvent(
      refundWebhook("refund.processed", { status: "processed", amount: 1 }),
    );

    expect(result).toEqual({ status: "terminal", detail: "refund_amount_mismatch" });
    expect(rpcMock).toHaveBeenCalledWith(
      "mark_payment_event_terminal",
      expect.objectContaining({ _error_code: "refund_amount_mismatch" }),
    );
  });

  it("marks a refund webhook without a refund id terminal", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      return { status: "ok" };
    });

    const event = refundWebhook("refund.created", { id: undefined });
    const result = await processRazorpayWebhookEvent(event);

    expect(result).toEqual({ status: "terminal", detail: "refund_id_missing" });
    expect(rpcMock).toHaveBeenCalledWith(
      "mark_payment_event_terminal",
      expect.objectContaining({ _error_code: "refund_id_missing" }),
    );
  });

  it("rejects a non-INR refund webhook as terminal", async () => {
    mockRefundLookup();
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      return { status: "ok" };
    });

    const result = await processRazorpayWebhookEvent(
      refundWebhook("refund.processed", { status: "processed" }, "USD"),
    );

    expect(result).toEqual({ status: "terminal", detail: "Unsupported currency" });
    expect(rpcMock).not.toHaveBeenCalledWith("apply_booking_refund_status", expect.anything());
  });
});

describe("additional payment safeguards", () => {
  it("webhook marks amount mismatch as retryable and does not confirm", async () => {
    fromMock.mockImplementation((table: string) => mockFrom(table, {
      bookings: { maybeSingle: { data: bookingBase, error: null } },
    }));
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "mark_payment_event_retryable") return { status: "FAILED_RETRYABLE" };
      if (name === "confirm_booking_payment") throw new Error("should not confirm");
      return { status: "ok" };
    });
    const result = await processRazorpayWebhookEvent({
      eventId: "evt_amt", eventType: "payment.captured",
      event: { payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 100, currency: "INR", notes: { booking_id: "b1" } } } } },
      rawBody: "{}",
    });
    expect(result.status).toBe("retryable");
    expect(result.detail).toBe("amount_mismatch");
  });

  it("createOrReusePaymentOrder returns in_progress when active attempt exists", async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === "bookings") return mockFrom(table, { bookings: { single: { data: { ...bookingBase, razorpay_order_id: null }, error: null } } });
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: vi.fn(async () => ({ data: null, error: null })) })),
            in: vi.fn(() => ({ order: vi.fn(() => ({ limit: vi.fn(async () => ({ data: [{ id: "a1", status: "CLAIMED", razorpay_order_id: null, expected_amount_paise: 55000 }], error: null })) })) })),
          })),
        })),
      } as any;
    });
    const res = await createOrReusePaymentOrder("b1", "u1");
    expect(res.kind).toBe("in_progress");
  });

  it("webhook marks booking_not_found capture as terminal (preserved for reconciliation)", async () => {
    fromMock.mockImplementation((table: string) => mockFrom(table, {
      bookings: { maybeSingle: { data: null, error: null } },
    }));
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 1 };
      if (name === "mark_payment_event_terminal") return { status: "FAILED_TERMINAL" };
      return { status: "ok" };
    });
    const result = await processRazorpayWebhookEvent({
      eventId: "evt_missing", eventType: "payment.captured",
      event: { payload: { payment: { entity: { id: "pay_1", order_id: "order_missing", amount: 55000, currency: "INR", notes: {} } } } },
      rawBody: "{}",
    });
    expect(result.status).toBe("terminal");
    expect(result.detail).toBe("booking_not_found");
  });

  it("webhook escalates repeated amount mismatch to terminal", async () => {
    fromMock.mockImplementation((table: string) => mockFrom(table, {
      bookings: { maybeSingle: { data: bookingBase, error: null } },
    }));
    rpcMock.mockImplementation(async (name: string) => {
      if (name === "receive_payment_event") return { status: "RECEIVED" };
      if (name === "claim_payment_event") return { status: "PROCESSING", processing_attempts: 8 };
      if (name === "mark_payment_event_terminal") return { status: "FAILED_TERMINAL" };
      return { status: "ok" };
    });
    const result = await processRazorpayWebhookEvent({
      eventId: "evt_amt_term", eventType: "payment.captured",
      event: { payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 100, currency: "INR", notes: { booking_id: "b1" } } } } },
      rawBody: "{}",
    });
    expect(result.status).toBe("terminal");
    expect(result.detail).toBe("amount_mismatch_terminal");
  });

  it("returns reconciliation_required when order created but record/attach fails", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ id: "order_new", amount: 55000, currency: "INR" }), { status: 200, headers: { "Content-Type": "application/json" } })) as any;
    try {
      fromMock.mockImplementation((table: string) => {
        if (table === "bookings") return mockFrom(table, { bookings: { single: { data: { ...bookingBase, razorpay_order_id: null }, error: null } } });
        if (table === "payment_attempts") return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({ maybeSingle: vi.fn(async () => ({ data: null, error: null })) })),
              in: vi.fn(() => ({ order: vi.fn(() => ({ limit: vi.fn(async () => ({ data: [], error: null })) })) })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ in: vi.fn(async () => ({ data: null, error: null })) })) })) })),
          })),
        } as any;
        return mockFrom(table, {});
      });
      rpcMock.mockImplementation(async (name: string) => {
        if (name === "claim_payment_attempt") return { id: "attempt_1" };
        if (name === "mark_payment_attempt_create_pending") return { id: "attempt_1", status: "CREATE_PENDING" };
        if (name === "record_payment_attempt_order_created") throw new Error("db write failed");
        return { status: "ok" };
      });
      const res = await createOrReusePaymentOrder("b1", "u1");
      expect(res.kind).toBe("reconciliation_required");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});


import crypto from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = supabaseAdmin as any;

export type PaymentUiState =
  | "awaiting_payment"
  | "processing"
  | "paid"
  | "failed"
  | "expired"
  | "reconciliation_required";

export type BookingPaymentSnapshot = {
  bookingId: string;
  userId: string;
  status: string;
  paymentStatus: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  amountPaidPaise: number | null;
  rentAmountPaise: number;
  platformFeePaise: number;
  totalPayablePaise: number;
  paymentExpiresAt: string | null;
  paidAt: string | null;
  updatedAt: string;
  uiState: PaymentUiState;
};

type BookingRow = {
  id: string;
  user_id: string;
  status: string;
  payment_status: string;
  total_price: number;
  rent_amount_paise: number | null;
  platform_fee_paise: number | null;
  total_payable_paise: number | null;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  amount_paid_paise: number | null;
  payment_expires_at: string | null;
  paid_at: string | null;
  updated_at: string;
};

function requireEnv(name: "RAZORPAY_KEY_ID" | "RAZORPAY_KEY_SECRET" | "RAZORPAY_WEBHOOK_SECRET") {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server environment variable: ${name}`);
  return value;
}

export function getRazorpayKeyId() {
  return requireEnv("RAZORPAY_KEY_ID");
}

export function computePayableFromRentPaise(rentPaise: number) {
  const platformFeePaise = Math.round(rentPaise * 0.1);
  return {
    rentAmountPaise: rentPaise,
    platformFeePaise,
    totalPayablePaise: rentPaise + platformFeePaise,
  };
}

export function computePayableFromBooking(booking: Pick<BookingRow, "total_price" | "rent_amount_paise" | "platform_fee_paise" | "total_payable_paise">) {
  if (
    booking.rent_amount_paise != null &&
    booking.platform_fee_paise != null &&
    booking.total_payable_paise != null
  ) {
    return {
      rentAmountPaise: booking.rent_amount_paise,
      platformFeePaise: booking.platform_fee_paise,
      totalPayablePaise: booking.total_payable_paise,
    };
  }
  const rentPaise = Math.round(Number(booking.total_price) * 100);
  return computePayableFromRentPaise(rentPaise);
}

export function isExpired(expiresAt: string | null, now = Date.now()) {
  if (!expiresAt) return true;
  const t = new Date(expiresAt).getTime();
  return Number.isNaN(t) || t <= now;
}

export function derivePaymentUiState(booking: BookingRow, now = Date.now()): PaymentUiState {
  if (booking.status === "CONFIRMED" && booking.payment_status === "PAID") return "paid";
  if (booking.payment_status === "REQUIRES_RECONCILIATION") return "reconciliation_required";
  if (booking.status === "PENDING" && booking.payment_status === "REQUIRES_PAYMENT") {
    return isExpired(booking.payment_expires_at, now) ? "expired" : "awaiting_payment";
  }
  if (booking.payment_status === "PROCESSING") return "processing";
  if (booking.payment_status === "FAILED") {
    return isExpired(booking.payment_expires_at, now) ? "expired" : "failed";
  }
  if (booking.payment_status === "EXPIRED") return "expired";
  return "awaiting_payment";
}

export function toPaymentSnapshot(booking: BookingRow): BookingPaymentSnapshot {
  const amounts = computePayableFromBooking(booking);
  return {
    bookingId: booking.id,
    userId: booking.user_id,
    status: booking.status,
    paymentStatus: booking.payment_status,
    razorpayOrderId: booking.razorpay_order_id,
    razorpayPaymentId: booking.razorpay_payment_id,
    amountPaidPaise: booking.amount_paid_paise,
    rentAmountPaise: amounts.rentAmountPaise,
    platformFeePaise: amounts.platformFeePaise,
    totalPayablePaise: amounts.totalPayablePaise,
    paymentExpiresAt: booking.payment_expires_at,
    paidAt: booking.paid_at,
    updatedAt: booking.updated_at,
    uiState: derivePaymentUiState(booking),
  };
}

async function getBookingForUser(bookingId: string, userId: string): Promise<BookingRow> {
  const { data, error } = await supabaseAdmin
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .single();
  if (error || !data) throw new Error("Booking not found");
  if (data.user_id !== userId) throw new Error("Not authorized to access this booking");
  return data as unknown as BookingRow;
}

export async function getBookingPaymentStatus(bookingId: string, userId: string) {
  const booking = await getBookingForUser(bookingId, userId);
  return toPaymentSnapshot(booking);
}

function makeAttemptKey(bookingId: string) {
  return `attempt_${bookingId}_${Date.now()}_${crypto.randomUUID().replace(/-/g, "")}`;
}

function makeReceipt(bookingId: string) {
  // Razorpay receipt max length is 40 chars; keep local receipt short and unique.
  const compact = bookingId.replace(/-/g, "").slice(0, 12);
  return `sp_${compact}_${Date.now().toString(36)}`;
}

async function createRazorpayOrder(args: { amountPaise: number; receipt: string; notes: Record<string, string> }) {
  const keyId = requireEnv("RAZORPAY_KEY_ID");
  const keySecret = requireEnv("RAZORPAY_KEY_SECRET");
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: args.amountPaise,
        currency: "INR",
        receipt: args.receipt,
        notes: args.notes,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeout);
    const message = err instanceof Error ? err.message : "Razorpay order creation failed";
    const wrapped = new Error(message);
    (wrapped as any).safe = false; // network/timeout/abort is ambiguous
    throw wrapped;
  } finally {
    clearTimeout(timeout);
  }
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) {
    const message = json?.error?.description || json?.error?.reason || `Razorpay order creation failed (${res.status})`;
    const err = new Error(message);
    (err as any).status = res.status;
    (err as any).safe = res.status >= 400 && res.status < 500;
    throw err;
  }
  if (!json?.id || typeof json.id !== "string") throw new Error("Razorpay order response missing id");
  return json as { id: string; amount: number; currency: string; receipt?: string; status?: string };
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await supabaseAdmin.rpc(name as any, args as any);
  if (error) throw new Error(error.message);
  return data;
}

export async function createOrReusePaymentOrder(bookingId: string, userId: string) {
  const booking = await getBookingForUser(bookingId, userId);
  const amounts = computePayableFromBooking(booking);
  const now = Date.now();

  if (booking.status === "CONFIRMED" && booking.payment_status === "PAID") {
    return {
      kind: "paid" as const,
      booking: toPaymentSnapshot(booking),
    };
  }

  if (booking.status !== "PENDING" || booking.payment_status !== "REQUIRES_PAYMENT") {
    return {
      kind: "unavailable" as const,
      booking: toPaymentSnapshot(booking),
      reason: "Booking is not awaiting payment.",
    };
  }

  if (isExpired(booking.payment_expires_at, now)) {
    return {
      kind: "expired" as const,
      booking: toPaymentSnapshot(booking),
      reason: "Payment window has expired.",
    };
  }

  // Reuse existing attached valid order for same booking/amount.
  if (booking.razorpay_order_id) {
    const { data: attachedAttempt } = await db.from("payment_attempts")
      .select("id,status,expected_amount_paise,razorpay_order_id,user_id,booking_id")
      .eq("booking_id", bookingId)
      .eq("razorpay_order_id", booking.razorpay_order_id)
      .maybeSingle();
    const attemptOk =
      attachedAttempt &&
      attachedAttempt.user_id === userId &&
      attachedAttempt.booking_id === bookingId &&
      attachedAttempt.razorpay_order_id === booking.razorpay_order_id &&
      Number(attachedAttempt.expected_amount_paise) === amounts.totalPayablePaise;
    if (attemptOk) {
      return {
        kind: "order" as const,
        booking: toPaymentSnapshot(booking),
        order: {
          keyId: getRazorpayKeyId(),
          orderId: booking.razorpay_order_id,
          amountPaise: amounts.totalPayablePaise,
          currency: "INR",
          bookingId,
          attemptId: (attachedAttempt as any).id,
        },
      };
    }
  }

  // Check for active/reconciliation attempt conflict.
  const { data: conflicts } = await db.from("payment_attempts")
    .select("id,status,razorpay_order_id,expected_amount_paise,claim_expires_at")
    .eq("booking_id", bookingId)
    .in("status", ["CLAIMED", "CREATE_PENDING", "ORDER_CREATED", "REQUIRES_RECONCILIATION"])
    .order("created_at", { ascending: false })
    .limit(1);
  const conflict = conflicts?.[0];
  if (conflict) {
    if (conflict.status === "REQUIRES_RECONCILIATION") {
      return {
        kind: "reconciliation_required" as const,
        booking: { ...toPaymentSnapshot(booking), uiState: "reconciliation_required" },
        reason: "A previous payment attempt requires reconciliation.",
      };
    }
    if (conflict.status === "ORDER_CREATED" && conflict.razorpay_order_id && Number(conflict.expected_amount_paise) === amounts.totalPayablePaise) {
      // Try to attach existing known order.
      try {
        await rpc("attach_booking_razorpay_order", {
          _booking_id: bookingId,
          _user_id: userId,
          _attempt_id: conflict.id,
          _razorpay_order_id: conflict.razorpay_order_id,
          _expected_amount_paise: amounts.totalPayablePaise,
        });
        const refreshed = await getBookingForUser(bookingId, userId);
        return {
          kind: "order" as const,
          booking: toPaymentSnapshot(refreshed),
          order: {
            keyId: getRazorpayKeyId(),
            orderId: conflict.razorpay_order_id,
            amountPaise: amounts.totalPayablePaise,
            currency: "INR",
            bookingId,
            attemptId: conflict.id,
          },
        };
      } catch {
        // fall through to in-progress response
      }
    }
    return {
      kind: "in_progress" as const,
      booking: { ...toPaymentSnapshot(booking), uiState: "processing" },
      reason: "A payment attempt is already in progress.",
    };
  }

  const attemptKey = makeAttemptKey(bookingId);
  const receipt = makeReceipt(bookingId);
  const claim = await rpc("claim_payment_attempt", {
    _booking_id: bookingId,
    _user_id: userId,
    _attempt_key: attemptKey,
    _receipt: receipt,
    _expected_amount_paise: amounts.totalPayablePaise,
    _currency: "INR",
    _claim_expires_at: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
  }) as any;

  await rpc("mark_payment_attempt_create_pending", {
    _attempt_id: claim.id,
    _booking_id: bookingId,
    _user_id: userId,
    _claim_expires_at: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
  });

  let order: { id: string };
  try {
    order = await createRazorpayOrder({
      amountPaise: amounts.totalPayablePaise,
      receipt,
      notes: { booking_id: bookingId, user_id: userId, attempt_id: claim.id },
    });
  } catch (err: any) {
    const safe = err?.safe === true;
    try {
      if (safe) {
        await rpc("mark_payment_attempt_failed_safe", {
          _attempt_id: claim.id,
          _booking_id: bookingId,
          _user_id: userId,
          _failure_code: "razorpay_create_failed",
          _failure_reason: String(err?.message || "Order creation failed").slice(0, 500),
        });
      } else {
        await rpc("mark_payment_attempt_requires_reconciliation", {
          _attempt_id: claim.id,
          _booking_id: bookingId,
          _user_id: userId,
          _failure_code: "razorpay_create_unknown",
          _failure_reason: String(err?.message || "Order creation outcome unknown").slice(0, 500),
        });
      }
    } catch { /* best effort; attempt remains in safe/reconcilable DB state */ }
    throw err;
  }

  // Razorpay order exists externally. Do not mark FAILED_SAFE after this point.
  try {
    await rpc("record_payment_attempt_order_created", {
      _attempt_id: claim.id,
      _booking_id: bookingId,
      _user_id: userId,
      _razorpay_order_id: order.id,
    });
  } catch (recordErr) {
    // Preserve known order id for reconciliation; never create another order blindly.
    try {
      await db.from("payment_attempts").update({
        status: "REQUIRES_RECONCILIATION",
        razorpay_order_id: order.id,
        failure_code: "record_order_failed",
        failure_reason: String((recordErr as any)?.message || "Failed to record created order").slice(0, 500),
        claim_expires_at: null,
        reconciliation_requested_at: new Date().toISOString(),
        reconciled_at: null,
        updated_at: new Date().toISOString(),
      }).eq("id", claim.id).eq("booking_id", bookingId).eq("user_id", userId).in("status", ["CLAIMED", "CREATE_PENDING", "ORDER_CREATED"]);
    } catch { /* best effort */ }
    return {
      kind: "reconciliation_required" as const,
      booking: { ...toPaymentSnapshot(booking), uiState: "reconciliation_required" },
      reason: "Payment order was created but could not be recorded safely. Reconciliation is required before retrying.",
    };
  }

  try {
    await rpc("attach_booking_razorpay_order", {
      _booking_id: bookingId,
      _user_id: userId,
      _attempt_id: claim.id,
      _razorpay_order_id: order.id,
      _expected_amount_paise: amounts.totalPayablePaise,
    });
  } catch (attachErr) {
    // Order is recorded on the attempt. Attaching failed; preserve for reconciliation/retry.
    try {
      await rpc("mark_payment_attempt_requires_reconciliation", {
        _attempt_id: claim.id,
        _booking_id: bookingId,
        _user_id: userId,
        _failure_code: "attach_order_failed",
        _failure_reason: String((attachErr as any)?.message || "Failed to attach created order").slice(0, 500),
      });
    } catch { /* best effort - attempt remains ORDER_CREATED with known order */ }
    return {
      kind: "reconciliation_required" as const,
      booking: { ...toPaymentSnapshot(booking), uiState: "reconciliation_required" },
      reason: "Payment order was created but could not be attached safely. Reconciliation is required before retrying.",
    };
  }

  const refreshed = await getBookingForUser(bookingId, userId);
  return {
    kind: "order" as const,
    booking: toPaymentSnapshot(refreshed),
    order: {
      keyId: getRazorpayKeyId(),
      orderId: order.id,
      amountPaise: amounts.totalPayablePaise,
      currency: "INR",
      bookingId,
      attemptId: claim.id,
    },
  };
}

export function verifyRazorpayPaymentSignature(args: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  const secret = requireEnv("RAZORPAY_KEY_SECRET");
  const payload = `${args.razorpayOrderId}|${args.razorpayPaymentId}`;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  const actual = Buffer.from(args.razorpaySignature);
  const expBuf = Buffer.from(expected);
  return actual.length === expBuf.length && crypto.timingSafeEqual(actual, expBuf);
}

export async function verifyAndConfirmPayment(args: {
  bookingId: string;
  userId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  const booking = await getBookingForUser(args.bookingId, args.userId);
  const amounts = computePayableFromBooking(booking);

  if (booking.status === "CONFIRMED" && booking.payment_status === "PAID") {
    if (
      booking.razorpay_order_id === args.razorpayOrderId &&
      booking.razorpay_payment_id === args.razorpayPaymentId &&
      booking.amount_paid_paise === amounts.totalPayablePaise
    ) {
      return toPaymentSnapshot(booking);
    }
  }

  if (!verifyRazorpayPaymentSignature(args)) {
    throw new Error("Invalid payment signature");
  }

  if (booking.razorpay_order_id !== args.razorpayOrderId) {
    throw new Error("Payment order does not match booking");
  }

  const data = await rpc("confirm_booking_payment", {
    _booking_id: args.bookingId,
    _razorpay_order_id: args.razorpayOrderId,
    _razorpay_payment_id: args.razorpayPaymentId,
    _amount_paise: amounts.totalPayablePaise,
  }) as unknown as BookingRow;

  return toPaymentSnapshot(data as BookingRow);
}


type WebhookProcessResult = { status: "processed" | "duplicate" | "ignored" | "retryable" | "terminal"; detail?: string };

function backoffMs(attempts: number) {
  const base = Math.min(30_000, 1000 * 2 ** Math.max(0, attempts - 1));
  return base;
}

function mapRazorpayRefundStatus(
  rawStatus: unknown,
  eventType: string,
): "PROCESSING" | "PROCESSED" | "FAILED" | null {
  const status = typeof rawStatus === "string" ? rawStatus.toLowerCase() : "";
  if (status === "processed") return "PROCESSED";
  if (status === "failed") return "FAILED";
  if (status === "pending") return "PROCESSING";
  if (eventType === "refund.processed") return "PROCESSED";
  if (eventType === "refund.failed") return "FAILED";
  if (eventType === "refund.created") return "PROCESSING";
  return null;
}

function razorpayRefundFailureReason(entity: any): string {
  const candidates = [
    entity?.failure_reason,
    entity?.error_description,
    entity?.error?.description,
    entity?.error?.reason,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim().slice(0, 500);
  }
  return "Razorpay reported the refund as failed";
}

const REFUND_EVENT_TYPES = new Set([
  "refund.created",
  "refund.processed",
  "refund.failed",
  "refund.speed_changed",
]);

export async function processRazorpayWebhookEvent(args: {
  eventId: string;
  eventType: string;
  event: any;
  rawBody: string;
}): Promise<WebhookProcessResult> {
  const isRefundEvent = args.eventType.startsWith("refund.");
  const paymentEntity = args.event?.payload?.payment?.entity;
  const refundEntity = args.event?.payload?.refund?.entity;

  let orderId: string | null = null;
  let paymentId: string | null = null;
  let amount: number | null = null;
  let currency: string | null = null;
  let bookingId: string | null = null;
  let razorpayRefundId: string | null = null;

  if (isRefundEvent) {
    razorpayRefundId = typeof refundEntity?.id === "string" ? refundEntity.id : null;
    paymentId =
      typeof refundEntity?.payment_id === "string"
        ? refundEntity.payment_id
        : typeof paymentEntity?.id === "string"
          ? paymentEntity.id
          : null;
    amount = typeof refundEntity?.amount === "number" ? refundEntity.amount : null;
    currency = typeof refundEntity?.currency === "string" ? refundEntity.currency : null;

    if (razorpayRefundId) {
      const { data: refundRow } = await db
        .from("booking_refunds")
        .select("booking_id")
        .eq("razorpay_refund_id", razorpayRefundId)
        .maybeSingle();
      bookingId =
        refundRow && typeof refundRow.booking_id === "string" ? refundRow.booking_id : null;
    }
    if (!bookingId && paymentId) {
      const { data: booking } = await supabaseAdmin
        .from("bookings")
        .select("id")
        .eq("razorpay_payment_id", paymentId)
        .maybeSingle();
      bookingId = booking && typeof booking.id === "string" ? booking.id : null;
    }
  } else {
    orderId = typeof paymentEntity?.order_id === "string" ? paymentEntity.order_id : null;
    paymentId = typeof paymentEntity?.id === "string" ? paymentEntity.id : null;
    amount = typeof paymentEntity?.amount === "number" ? paymentEntity.amount : null;
    currency = typeof paymentEntity?.currency === "string" ? paymentEntity.currency : null;
    const notes = paymentEntity?.notes ?? {};
    bookingId = typeof notes?.booking_id === "string" ? notes.booking_id : null;
  }

  const received = await rpc("receive_payment_event", {
    _event_id: args.eventId,
    _event_type: args.eventType,
    _booking_id: bookingId,
    _razorpay_order_id: orderId,
    _razorpay_payment_id: paymentId,
    _amount_paise: amount,
    _payload: args.event,
  }) as any;

  if (received?.status === "PROCESSED") return { status: "duplicate", detail: "already_processed" };
  if (received?.status === "FAILED_TERMINAL") return { status: "terminal", detail: "terminal" };

  const lockOwner = `webhook_${crypto.randomUUID()}`;
  const claimed = await rpc("claim_payment_event", {
    _event_id: args.eventId,
    _lock_owner: lockOwner,
    _lease_seconds: 60,
  }) as any;
  if (!claimed) {
    const { data: current } = await db.from("payment_events")
      .select("status,next_retry_at,lock_expires_at")
      .eq("event_id", args.eventId)
      .maybeSingle();
    const cur = current as any;
    if (cur?.status === "PROCESSED") return { status: "duplicate" };
    if (cur?.status === "FAILED_TERMINAL") return { status: "terminal", detail: "terminal" };
    if (cur?.status === "FAILED_RETRYABLE") {
      const nextRetryAt = cur?.next_retry_at ? new Date(cur.next_retry_at).getTime() : 0;
      if (nextRetryAt > Date.now()) {
        // Not due yet. Return retryable so webhook responds non-2xx and Razorpay retries later.
        // External scheduler/cron is still recommended for deterministic retries.
        return { status: "retryable", detail: "not_due" };
      }
      // Due but not claimed (race/lease) - ask sender to retry.
      return { status: "retryable", detail: "claim_race" };
    }
    if (cur?.status === "PROCESSING") {
      return { status: "ignored", detail: "processing" };
    }
    return { status: "ignored", detail: "not_claimed" };
  }

  try {
    if (isRefundEvent) {
      if (!REFUND_EVENT_TYPES.has(args.eventType)) {
        await rpc("mark_payment_event_processed", { _event_id: args.eventId, _lock_owner: lockOwner });
        return { status: "processed", detail: "ignored_refund_event_type" };
      }

      if (!razorpayRefundId) {
        await rpc("mark_payment_event_terminal", {
          _event_id: args.eventId,
          _lock_owner: lockOwner,
          _error_code: "refund_id_missing",
          _error_message: "Refund webhook did not contain a Razorpay refund id",
        });
        return { status: "terminal", detail: "refund_id_missing" };
      }

      if (currency && currency !== "INR") {
        throw Object.assign(new Error("Unsupported currency"), { terminal: true });
      }

      const status = mapRazorpayRefundStatus(refundEntity?.status, args.eventType);
      if (!status) {
        // Speed-only or informational events have no status transition; they are
        // acknowledged so Razorpay stops retrying them.
        await rpc("mark_payment_event_processed", { _event_id: args.eventId, _lock_owner: lockOwner });
        return { status: "processed", detail: "refund_informational" };
      }

      try {
        await rpc("apply_booking_refund_status", {
          _razorpay_refund_id: razorpayRefundId,
          _status: status,
          _amount_paise: amount,
          _failure_code: status === "FAILED" ? "razorpay_refund_failed" : null,
          _failure_reason:
            status === "FAILED" ? razorpayRefundFailureReason(refundEntity) : null,
          _source: "WEBHOOK",
          _event_id: args.eventId,
          _payload: args.event,
        });
        await rpc("mark_payment_event_processed", { _event_id: args.eventId, _lock_owner: lockOwner });
        return { status: "processed", detail: `refund_${args.eventType}` };
      } catch (err: any) {
        const msg = String(err?.message || "refund_apply_failed");
        if (/refund not found/i.test(msg)) {
          // The create response may not be recorded yet. Retry so the webhook
          // eventually matches the durable refund row instead of dropping it.
          const attempts = Number(claimed.processing_attempts || 1);
          if (attempts >= 8) {
            await rpc("mark_payment_event_terminal", {
              _event_id: args.eventId,
              _lock_owner: lockOwner,
              _error_code: "refund_not_found_terminal",
              _error_message: "Refund webhook could not be matched to a refund record; reconciliation required",
            });
            return { status: "terminal", detail: "refund_not_found_terminal" };
          }
          await rpc("mark_payment_event_retryable", {
            _event_id: args.eventId,
            _lock_owner: lockOwner,
            _error_code: "refund_not_found",
            _error_message: msg.slice(0, 500),
            _next_retry_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
          });
          return { status: "retryable", detail: "refund_not_found" };
        }
        if (/amount does not match/i.test(msg)) {
          await rpc("mark_payment_event_terminal", {
            _event_id: args.eventId,
            _lock_owner: lockOwner,
            _error_code: "refund_amount_mismatch",
            _error_message: msg.slice(0, 500),
          });
          return { status: "terminal", detail: "refund_amount_mismatch" };
        }
        throw err;
      }
    }

    // Only handle relevant events
    if (args.eventType === "payment.captured") {
      if (!orderId || !paymentId || amount == null) throw Object.assign(new Error("Missing payment entity fields"), { terminal: true });
      if (currency && currency !== "INR") throw Object.assign(new Error("Unsupported currency"), { terminal: true });

      let booking: any = null;
      if (bookingId) {
        const { data } = await supabaseAdmin.from("bookings").select("*").eq("id", bookingId).maybeSingle();
        booking = data;
      }
      if (!booking && orderId) {
        const { data } = await supabaseAdmin.from("bookings").select("*").eq("razorpay_order_id", orderId).maybeSingle();
        booking = data;
      }

      if (!booking) {
        await rpc("mark_payment_event_terminal", {
          _event_id: args.eventId,
          _lock_owner: lockOwner,
          _error_code: "booking_not_found",
          _error_message: "Captured payment event could not be matched to a booking; reconciliation required",
        });
        return { status: "terminal", detail: "booking_not_found" };
      }

      const amounts = computePayableFromBooking(booking as BookingRow);
      if (amount !== amounts.totalPayablePaise) {
        const attempts = Number(claimed.processing_attempts || 1);
        if (attempts >= 8) {
          await rpc("mark_payment_event_terminal", {
            _event_id: args.eventId,
            _lock_owner: lockOwner,
            _error_code: "amount_mismatch_terminal",
            _error_message: "Captured amount does not match booking payable amount; reconciliation required",
          });
          return { status: "terminal", detail: "amount_mismatch_terminal" };
        }
        await rpc("mark_payment_event_retryable", {
          _event_id: args.eventId,
          _lock_owner: lockOwner,
          _error_code: "amount_mismatch",
          _error_message: "Captured amount does not match booking payable amount",
          _next_retry_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
        });
        return { status: "retryable", detail: "amount_mismatch" };
      }

      if (booking.razorpay_order_id && booking.razorpay_order_id !== orderId) {
        await rpc("mark_payment_event_terminal", {
          _event_id: args.eventId,
          _lock_owner: lockOwner,
          _error_code: "order_mismatch",
          _error_message: "Payment order does not match booking",
        });
        return { status: "terminal", detail: "order_mismatch" };
      }

      try {
        await rpc("confirm_booking_payment", {
          _booking_id: booking.id,
          _razorpay_order_id: orderId,
          _razorpay_payment_id: paymentId,
          _amount_paise: amount,
        });
        await rpc("mark_payment_event_processed", { _event_id: args.eventId, _lock_owner: lockOwner });
        return { status: "processed", detail: "confirmed" };
      } catch (err: any) {
        const msg = String(err?.message || "confirm_failed");
        if (/expired/i.test(msg)) {
          // Captured after expiry - do not confirm. Mark as terminal for this event and leave reconciliation to ops.
          await rpc("mark_payment_event_terminal", {
            _event_id: args.eventId,
            _lock_owner: lockOwner,
            _error_code: "captured_after_expiry",
            _error_message: "Payment captured after booking expiry; reconciliation required",
          });
          return { status: "terminal", detail: "captured_after_expiry" };
        }
        if (/already confirmed with different payment details/i.test(msg)) {
          await rpc("mark_payment_event_terminal", {
            _event_id: args.eventId,
            _lock_owner: lockOwner,
            _error_code: "confirm_conflict",
            _error_message: msg.slice(0, 500),
          });
          return { status: "terminal", detail: "confirm_conflict" };
        }
        // transient/unknown
        const attempts = Number(claimed.processing_attempts || 1);
        if (attempts >= 8) {
          await rpc("mark_payment_event_terminal", {
            _event_id: args.eventId,
            _lock_owner: lockOwner,
            _error_code: "confirm_failed_terminal",
            _error_message: msg.slice(0, 500),
          });
          return { status: "terminal", detail: "confirm_failed_terminal" };
        }
        await rpc("mark_payment_event_retryable", {
          _event_id: args.eventId,
          _lock_owner: lockOwner,
          _error_code: "confirm_failed_retryable",
          _error_message: msg.slice(0, 500),
          _next_retry_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
        });
        return { status: "retryable", detail: "confirm_failed_retryable" };
      }
    }

    if (args.eventType === "payment.failed") {
      // Record-only: do not mark booking failed without authoritative state checks; UI/status can derive.
      await rpc("mark_payment_event_processed", { _event_id: args.eventId, _lock_owner: lockOwner });
      return { status: "processed", detail: "payment_failed_recorded" };
    }

    await rpc("mark_payment_event_processed", { _event_id: args.eventId, _lock_owner: lockOwner });
    return { status: "processed", detail: "ignored_event_type" };
  } catch (err: any) {
    const attempts = Number(claimed.processing_attempts || 1);
    const terminal = err?.terminal === true || attempts >= 8;
    const msg = String(err?.message || "processing_failed").slice(0, 500);
    try {
      if (terminal) {
        await rpc("mark_payment_event_terminal", {
          _event_id: args.eventId,
          _lock_owner: lockOwner,
          _error_code: "processing_terminal",
          _error_message: msg,
        });
      } else {
        await rpc("mark_payment_event_retryable", {
          _event_id: args.eventId,
          _lock_owner: lockOwner,
          _error_code: "processing_retryable",
          _error_message: msg,
          _next_retry_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
        });
      }
    } catch { /* ignore secondary failure */ }
    return { status: terminal ? "terminal" : "retryable", detail: msg };
  }
}

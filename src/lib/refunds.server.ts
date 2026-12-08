import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];

export type RefundStatus = Enums["refund_status"];
type RefundRow = Tables["booking_refunds"]["Row"];
type BookingRow = Tables["bookings"]["Row"];

export type RefundSummary = {
  id: string;
  status: RefundStatus;
  amountPaise: number;
  refundPercentage: number;
  razorpayRefundId: string | null;
  reconciliationRequired: boolean;
  attemptNo: number;
};

export type CancelBookingWithRefundResult = {
  bookingId: string;
  bookingStatus: string;
  refund: RefundSummary | null;
};

export type RetryRefundResult = RefundSummary & {
  bookingId: string;
};

function requireRazorpayEnv(name: "RAZORPAY_KEY_ID" | "RAZORPAY_KEY_SECRET") {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server environment variable: ${name}`);
  return value;
}

function razorpayAuthHeader() {
  const keyId = requireRazorpayEnv("RAZORPAY_KEY_ID");
  const keySecret = requireRazorpayEnv("RAZORPAY_KEY_SECRET");
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabaseAdmin.rpc(name as any, args as any);
  if (error) throw new Error(error.message);
  return data;
}

function toSummary(refund: RefundRow): RefundSummary {
  return {
    id: refund.id,
    status: refund.status,
    amountPaise: refund.amount_paise,
    refundPercentage: refund.refund_percentage,
    razorpayRefundId: refund.razorpay_refund_id,
    reconciliationRequired: refund.reconciliation_required,
    attemptNo: refund.attempt_no,
  };
}

async function getBooking(bookingId: string): Promise<BookingRow | null> {
  const { data, error } = await supabaseAdmin
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as BookingRow | null) ?? null;
}

async function getRefund(refundId: string): Promise<RefundRow | null> {
  const { data, error } = await supabaseAdmin
    .from("booking_refunds")
    .select("*")
    .eq("id", refundId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as RefundRow | null) ?? null;
}

/**
 * Admin authorization is enforced server-side against the role table, not just
 * by the AdminGuard UI. The refund RPCs independently require a service-role
 * caller, so a non-admin browser session cannot reach them at all.
 */
async function assertAdmin(userId: string): Promise<void> {
  const { data, error } = await supabaseAdmin.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  } as any);
  if (error) throw new Error("Unable to verify admin access");
  if (data !== true) throw new Error("Admin access required");
}

function normalizeReason(reason: string | undefined) {
  const value = (reason ?? "Customer cancelled booking").trim();
  return value.slice(0, 500) || "Customer cancelled booking";
}

/** Deterministic body/headers so Razorpay idempotency replays are byte-identical. */
function refundReceipt(refund: RefundRow) {
  return `sp_r_${refund.id.replace(/-/g, "").slice(0, 16)}`;
}

function refundNotes(refund: RefundRow) {
  return {
    booking_id: refund.booking_id,
    refund_id: refund.id,
    reason: refund.reason.slice(0, 200),
  };
}

type RazorpayRefund = {
  id: string;
  amount?: number;
  currency?: string;
  payment_id?: string;
  status?: string;
  receipt?: string | null;
  notes?: Record<string, unknown>;
};

function classifyRazorpayRefundStatus(value: unknown): RefundStatus {
  const status = typeof value === "string" ? value.toLowerCase() : "";
  if (status === "processed") return "PROCESSED";
  if (status === "failed") return "FAILED";
  // "pending" and any unknown accepted state stay in flight, never terminal.
  return "PROCESSING";
}

async function parseJson(response: Response): Promise<any> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function razorpayErrorFrom(json: any, fallback: string) {
  const description = json?.error?.description;
  const reason = json?.error?.reason;
  const message = typeof description === "string" ? description : typeof reason === "string" ? reason : "";
  return message || fallback;
}

async function markReconciliationRequired(
  refundId: string,
  failureCode: string,
  failureReason: string,
): Promise<RefundRow> {
  const row = (await rpc("mark_booking_refund_reconciliation_required", {
    _refund_id: refundId,
    _failure_code: failureCode,
    _failure_reason: failureReason.slice(0, 500),
  })) as RefundRow;
  return row;
}

async function markFailedSafe(
  refundId: string,
  failureCode: string,
  failureReason: string,
): Promise<RefundRow> {
  const row = (await rpc("mark_booking_refund_failed_safe", {
    _refund_id: refundId,
    _failure_code: failureCode,
    _failure_reason: failureReason.slice(0, 500),
  })) as RefundRow;
  return row;
}

/**
 * Creates the Razorpay refund for a local refund row. The local row's
 * idempotency key is sent as X-Refund-Idempotency, so retrying an unknown
 * outcome can never create a second refund for the same logical request.
 *
 * Outcomes:
 *   - 2xx with an id: record it. Acceptance is NOT success; status comes from
 *     Razorpay's refund status and later authoritative webhooks.
 *   - 4xx (except 409): safe failure, no refund exists.
 *   - 5xx / network / timeout / 409: ambiguous, require reconciliation.
 */
async function createRazorpayRefundForRow(refund: RefundRow): Promise<RefundRow> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(refund.razorpay_payment_id)}/refund`,
      {
        method: "POST",
        headers: {
          Authorization: razorpayAuthHeader(),
          "Content-Type": "application/json",
          "X-Refund-Idempotency": refund.idempotency_key,
        },
        body: JSON.stringify({
          amount: refund.amount_paise,
          speed: "normal",
          receipt: refundReceipt(refund),
          notes: refundNotes(refund),
        }),
        signal: controller.signal,
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Razorpay refund request failed";
    return markReconciliationRequired(refund.id, "razorpay_refund_create_unknown", message);
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const json = await parseJson(response);
    const message = razorpayErrorFrom(json, `Razorpay refund request failed (${response.status})`);
    if (response.status >= 400 && response.status < 500 && response.status !== 409) {
      return markFailedSafe(refund.id, "razorpay_refund_rejected", message);
    }
    return markReconciliationRequired(refund.id, "razorpay_refund_create_unknown", message);
  }

  const json = (await parseJson(response)) as RazorpayRefund | null;
  if (!json || typeof json.id !== "string" || !json.id) {
    return markReconciliationRequired(
      refund.id,
      "razorpay_refund_response_invalid",
      "Razorpay refund response did not include a refund id",
    );
  }

  const status = classifyRazorpayRefundStatus(json.status);
  try {
    return (await rpc("record_booking_refund_razorpay", {
      _refund_id: refund.id,
      _razorpay_refund_id: json.id,
      _status: status,
      _response: json,
    })) as RefundRow;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to record Razorpay refund";
    const fallback = await markReconciliationRequired(
      refund.id,
      "razorpay_refund_record_failed",
      message,
    );
    // The Razorpay refund exists; keep the idempotency key so reconciliation
    // replays the same request instead of creating a duplicate.
    return fallback;
  }
}

async function fetchRazorpayRefund(razorpayRefundId: string): Promise<RazorpayRefund> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetch(
      `https://api.razorpay.com/v1/refunds/${encodeURIComponent(razorpayRefundId)}`,
      {
        method: "GET",
        headers: { Authorization: razorpayAuthHeader() },
        signal: controller.signal,
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Razorpay refund lookup failed";
    throw new Error(`Could not reach Razorpay to reconcile the refund: ${message}`);
  } finally {
    clearTimeout(timeout);
  }

  const json = await parseJson(response);
  if (!response.ok) {
    throw new Error(razorpayErrorFrom(json, `Razorpay refund lookup failed (${response.status})`));
  }
  if (!json || typeof json.id !== "string" || !json.id) {
    throw new Error("Razorpay refund lookup returned an invalid response");
  }
  return json as RazorpayRefund;
}

/**
 * Customer cancellation. Paid bookings always go through the refund RPC, so a
 * client can never cancel a captured payment without creating a refund record.
 * Unpaid bookings keep the existing pre-start cancellation rule.
 */
export async function cancelBookingWithRefund(args: {
  bookingId: string;
  userId: string;
  reason?: string;
}): Promise<CancelBookingWithRefundResult> {
  const booking = await getBooking(args.bookingId);
  if (!booking) throw new Error("Booking not found");
  if (booking.user_id !== args.userId) throw new Error("Not authorized to access this booking");

  const reason = normalizeReason(args.reason);

  const hasCapturedPayment =
    booking.payment_status === "PAID" &&
    typeof booking.razorpay_payment_id === "string" &&
    booking.razorpay_payment_id.trim() !== "" &&
    Number(booking.amount_paid_paise ?? 0) > 0;

  if (!hasCapturedPayment) {
    if (booking.payment_status === "PAID") {
      throw new Error("Booking has no captured payment to refund");
    }
    const cancelled = (await rpc("cancel_booking_without_refund", {
      _booking_id: booking.id,
      _user_id: args.userId,
      _requested_by: args.userId,
      _reason: reason,
    })) as BookingRow;
    return {
      bookingId: cancelled.id,
      bookingStatus: cancelled.status,
      refund: null,
    };
  }

  const idempotencyKey = `refund_init_${booking.id}`;
  const created = (await rpc("cancel_booking_and_create_refund", {
    _booking_id: booking.id,
    _user_id: args.userId,
    _requested_by: args.userId,
    _reason: reason,
    _idempotency_key: idempotencyKey,
  })) as RefundRow;

  const refund = await ensureRazorpayRefund(created);
  return {
    bookingId: refund.booking_id,
    bookingStatus: "CANCELLED",
    refund: toSummary(refund),
  };
}

async function ensureRazorpayRefund(refund: RefundRow): Promise<RefundRow> {
  if (refund.razorpay_refund_id) return refund;
  if (refund.status === "PROCESSED" || refund.status === "FAILED") return refund;
  // An ambiguous earlier create must be reconciled by an admin, not replayed
  // automatically from a customer request.
  if (refund.reconciliation_required) return refund;
  return createRazorpayRefundForRow(refund);
}

/** Admin-only retry of a failed refund. Creates a new attempt with the same amount. */
export async function retryBookingRefund(args: {
  refundId: string;
  adminId: string;
}): Promise<RetryRefundResult> {
  await assertAdmin(args.adminId);

  const previous = await getRefund(args.refundId);
  if (!previous) throw new Error("Refund not found");

  const idempotencyKey = `refund_retry_${previous.id}`;
  const created = (await rpc("create_booking_refund_retry", {
    _refund_id: previous.id,
    _requested_by: args.adminId,
    _idempotency_key: idempotencyKey,
  })) as RefundRow;

  const refund = await ensureRazorpayRefund(created);
  return { ...toSummary(refund), bookingId: refund.booking_id };
}

/**
 * Admin-only reconciliation. When Razorpay already knows the refund id we read
 * the authoritative status (covering missed webhooks). When the create outcome
 * was ambiguous we replay the exact same idempotent request, which is safe even
 * if Razorpay created it the first time.
 */
export async function reconcileBookingRefund(args: {
  refundId: string;
  adminId: string;
}): Promise<RetryRefundResult> {
  await assertAdmin(args.adminId);

  const refund = await getRefund(args.refundId);
  if (!refund) throw new Error("Refund not found");

  if (refund.razorpay_refund_id) {
    const remote = await fetchRazorpayRefund(refund.razorpay_refund_id);
    const status = classifyRazorpayRefundStatus(remote.status);
    const amountPaise = typeof remote.amount === "number" ? remote.amount : null;
    const applied = (await rpc("apply_booking_refund_status", {
      _razorpay_refund_id: refund.razorpay_refund_id,
      _status: status,
      _amount_paise: amountPaise,
      _failure_code: status === "FAILED" ? "razorpay_refund_failed" : null,
      _failure_reason:
        status === "FAILED" ? "Razorpay reported the refund as failed" : null,
      _source: "RECONCILIATION",
      _event_id: null,
      _payload: remote as any,
    })) as RefundRow;
    return { ...toSummary(applied), bookingId: applied.booking_id };
  }

  if (refund.status === "FAILED") {
    throw new Error("Failed refunds must be retried, not reconciled");
  }

  if (!refund.reconciliation_required && refund.status !== "PENDING" && refund.status !== "PROCESSING") {
    throw new Error("Refund does not require reconciliation");
  }

  const ensured = await createRazorpayRefundForRow(refund);
  return { ...toSummary(ensured), bookingId: ensured.booking_id };
}

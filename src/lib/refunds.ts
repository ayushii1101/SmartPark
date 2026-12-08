import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];
type Functions = Database["public"]["Functions"];

export type RefundStatus = Database["public"]["Enums"]["refund_status"];
export type BookingRefundRow = Tables["booking_refunds"]["Row"];

/** The subset of a refund row that the customer/owner UI needs. */
export type BookingRefundSummary = Pick<
  BookingRefundRow,
  | "id"
  | "booking_id"
  | "amount_paise"
  | "refund_percentage"
  | "status"
  | "razorpay_refund_id"
  | "requested_at"
  | "processed_at"
  | "failed_at"
  | "failure_code"
  | "failure_reason"
  | "reconciliation_required"
  | "attempt_no"
  | "created_at"
>;

export type RefundQuote = Functions["booking_refund_quote"]["Returns"][number];
export type AdminRefundRow = Functions["admin_list_booking_refunds"]["Returns"][number];
export type AdminRefundEvent = Functions["admin_booking_refund_events"]["Returns"][number];

export const REFUND_PERCENT_BEFORE_START = 100;
export const REFUND_PERCENT_AFTER_START = 50;

export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  PENDING: "Refund pending",
  PROCESSING: "Refund processing",
  PROCESSED: "Refund processed",
  FAILED: "Refund failed",
};

/**
 * The confirmed policy is binary: 100% before the authoritative session start
 * and 50% once the session has started. Only the server may use this to create
 * a refund; the UI uses it only for an estimate before confirmation.
 */
export function refundPercentageFor(sessionStarted: boolean): number {
  return sessionStarted ? REFUND_PERCENT_AFTER_START : REFUND_PERCENT_BEFORE_START;
}

/**
 * Integer-paise refund calculation. Mirrors the database's
 * round(captured * percentage / 100). Never accepts a client value for a real
 * refund; the database recomputes from the captured payment.
 */
export function calculateRefundAmountPaise(capturedPaise: number, percentage: number): number {
  if (!Number.isFinite(capturedPaise) || capturedPaise <= 0) return 0;
  if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) return 0;
  return Math.round((capturedPaise * percentage) / 100);
}

/** Authoritative session start: Guard entry wins, scheduled start is the fallback. */
export function refundSessionStart(booking: {
  entry_verified_at: string | null;
  start_time: string;
}): Date {
  const value = booking.entry_verified_at ?? booking.start_time;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(booking.start_time) : date;
}

export type RefundDisplayEstimate = {
  capturedPaise: number;
  percentage: number;
  expectedPaise: number;
  sessionStarted: boolean;
  sessionStartedAt: Date;
};

/**
 * Display-only estimate built from booking data already returned by the
 * database. The cancel/refund server function and DB trigger remain the only
 * source of truth for the amount actually refunded.
 */
export function estimateRefundForDisplay(
  booking: {
    amount_paid_paise: number | null;
    entry_verified_at: string | null;
    start_time: string;
  },
  now = new Date(),
): RefundDisplayEstimate {
  const capturedPaise = Math.max(0, Math.round(Number(booking.amount_paid_paise ?? 0)));
  const sessionStartedAt = refundSessionStart(booking);
  const sessionStarted = sessionStartedAt.getTime() <= now.getTime();
  const percentage = refundPercentageFor(sessionStarted);
  return {
    capturedPaise,
    percentage,
    expectedPaise: calculateRefundAmountPaise(capturedPaise, percentage),
    sessionStarted,
    sessionStartedAt,
  };
}

export function refundStatusLabel(status: string | null | undefined): string {
  if (!status) return "No refund";
  return REFUND_STATUS_LABELS[status as RefundStatus] ?? status;
}

export function refundStatusMessage(refund: BookingRefundSummary | null | undefined): string | null {
  if (!refund) return null;
  if (refund.status === "PENDING" || refund.status === "PROCESSING") {
    return "Your refund is pending with Razorpay. Normal refunds usually reach the original payment method in 5–7 working days.";
  }
  if (refund.status === "FAILED") {
    return "The refund could not be completed. Support will reconcile and retry it; no action is needed from you.";
  }
  return null;
}

export function refundErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/no captured payment|not captured|has no captured/i.test(message)) {
    return "This booking has no captured payment to refund.";
  }
  if (/already exists|already pending|already processed/i.test(message)) {
    return "A refund already exists for this booking. Check the refund status below.";
  }
  if (/can no longer be cancelled|already cancelled|has started/i.test(message)) {
    return "This booking can no longer be cancelled.";
  }
  if (/reconcil|unknown|timeout|network/i.test(message)) {
    return "The refund outcome is being reconciled with Razorpay. Please check back shortly.";
  }
  if (/not authorized|admin access|permission/i.test(message)) {
    return "You do not have permission to perform this refund action.";
  }
  if (/different booking|does not belong/i.test(message)) {
    return "The refund request does not match this booking.";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (message) return message;
  return "We couldn't complete the refund request. Please try again.";
}

export const refundQuoteQuery = (bookingId: string, enabled = true) =>
  queryOptions({
    queryKey: ["booking-refund-quote", bookingId],
    enabled: enabled && Boolean(bookingId),
    queryFn: async (): Promise<RefundQuote | null> => {
      const { data, error } = await supabase.rpc("booking_refund_quote", {
        _booking_id: bookingId,
      });
      if (error) throw new Error(refundErrorMessage(error));
      return data?.[0] ?? null;
    },
  });

export const adminRefundsQuery = (filters: {
  status?: string | null;
  search?: string | null;
  limit?: number;
}) =>
  queryOptions({
    queryKey: [
      "admin-refunds",
      filters.status ?? "ALL",
      filters.search ?? "",
      filters.limit ?? 100,
    ],
    queryFn: async (): Promise<AdminRefundRow[]> => {
      const args: Functions["admin_list_booking_refunds"]["Args"] = {
        _limit: filters.limit ?? 100,
      };
      if (filters.status) args._status = filters.status;
      if (filters.search) args._search = filters.search;
      const { data, error } = await supabase.rpc("admin_list_booking_refunds", args);
      if (error) throw new Error(refundErrorMessage(error));
      return data ?? [];
    },
  });

export const adminRefundEventsQuery = (refundId: string) =>
  queryOptions({
    queryKey: ["admin-refund-events", refundId],
    enabled: Boolean(refundId),
    queryFn: async (): Promise<AdminRefundEvent[]> => {
      const { data, error } = await supabase.rpc("admin_booking_refund_events", {
        _refund_id: refundId,
      });
      if (error) throw new Error(refundErrorMessage(error));
      return data ?? [];
    },
  });

export type CancelBookingWithRefundResult =
  import("./refunds.server").CancelBookingWithRefundResult;
export type RetryRefundResult = import("./refunds.server").RetryRefundResult;

/** Customer cancellation of a paid booking. The server creates the refund. */
export const cancelBookingWithRefundFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const input = (data ?? {}) as { bookingId?: string; reason?: string };
    if (!input.bookingId || typeof input.bookingId !== "string") {
      throw new Error("Booking ID is required");
    }
    const { cancelBookingWithRefund } = await import("./refunds.server");
    return cancelBookingWithRefund({
      bookingId: input.bookingId,
      userId: context.userId,
      reason: input.reason ?? "Customer cancelled booking",
    });
  });

export async function cancelBookingWithRefund(input: {
  bookingId: string;
  reason?: string;
}): Promise<CancelBookingWithRefundResult> {
  return cancelBookingWithRefundFn({ data: input } as never);
}

/** Admin-only safe retry of a failed refund. Amounts are recomputed server-side. */
export const retryRefundFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const input = (data ?? {}) as { refundId?: string };
    if (!input.refundId || typeof input.refundId !== "string") {
      throw new Error("Refund ID is required");
    }
    const { retryBookingRefund } = await import("./refunds.server");
    return retryBookingRefund({ refundId: input.refundId, adminId: context.userId });
  });

export async function retryRefund(input: { refundId: string }): Promise<RetryRefundResult> {
  return retryRefundFn({ data: input } as never);
}

/** Admin-only reconciliation with Razorpay (missed webhooks / ambiguous creates). */
export const reconcileRefundFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const input = (data ?? {}) as { refundId?: string };
    if (!input.refundId || typeof input.refundId !== "string") {
      throw new Error("Refund ID is required");
    }
    const { reconcileBookingRefund } = await import("./refunds.server");
    return reconcileBookingRefund({ refundId: input.refundId, adminId: context.userId });
  });

export async function reconcileRefund(input: { refundId: string }): Promise<RetryRefundResult> {
  return reconcileRefundFn({ data: input } as never);
}

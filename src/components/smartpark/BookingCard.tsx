import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Car,
  Clock,
  CreditCard,
  Loader2,
  MapPin,
  ParkingSquare,
  QrCode,
  ReceiptText,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BookingQrModal } from "@/components/smartpark/BookingQrModal";
import { Modal } from "@/components/smartpark/Modal";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { canCancel, formatINR } from "@/lib/booking";
import { cancelBooking, cancelBookingErrorMessage, type UserBooking } from "@/lib/bookings";
import {
  cancelBookingWithRefund,
  estimateRefundForDisplay,
  refundErrorMessage,
  refundStatusLabel,
  refundStatusMessage,
} from "@/lib/refunds";
import { createPaymentOrderFn, getPaymentStatusFn, verifyPaymentFn } from "@/lib/payments";
import { vehicleLabel } from "@/lib/types";
import { vehicleRegistrationLabel } from "@/lib/vehicle";
import { cn } from "@/lib/utils";

const dateFormatter = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" });
const timeFormatter = new Intl.DateTimeFormat("en-IN", { timeStyle: "short" });
const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
}

function formatTime(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : timeFormatter.format(date);
}

function formatDateTime(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormatter.format(date);
}

function bookingReference(id: string) {
  return id.slice(0, 8).toUpperCase();
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  );
}

function hasActivePaymentWindow(booking: UserBooking) {
  const exp = booking.payment_expires_at ? new Date(booking.payment_expires_at).getTime() : NaN;
  return Number.isFinite(exp) && exp > Date.now();
}

function displayStatus(booking: UserBooking) {
  if (booking.status === "CONFIRMED" && booking.payment_status === "PAID") return "CONFIRMED";
  if (booking.status === "CANCELLED") return "CANCELLED";
  if (booking.status === "COMPLETED") return "COMPLETED";
  if ((booking.payment_status as string) === "REQUIRES_RECONCILIATION")
    return "RECONCILIATION_REQUIRED";
  if (booking.payment_status === "FAILED") {
    return hasActivePaymentWindow(booking) ? "PAYMENT_FAILED" : "EXPIRED";
  }
  if (booking.status === "PENDING" && booking.payment_status === "REQUIRES_PAYMENT") {
    return hasActivePaymentWindow(booking) ? "AWAITING_PAYMENT" : "EXPIRED";
  }
  if (booking.payment_status === "PROCESSING") return "PAYMENT_PROCESSING";
  if (booking.payment_status === "EXPIRED") return "EXPIRED";
  return booking.status;
}

async function loadRazorpay() {
  if (typeof window === "undefined")
    throw new Error("Razorpay Checkout is only available in the browser");
  if ((window as any).Razorpay) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(
      'script[data-razorpay-checkout="true"]',
    ) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Razorpay Checkout")),
        { once: true },
      );
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset["razorpayCheckout"] = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Razorpay Checkout"));
    document.body.appendChild(script);
  });
}

export function BookingCard({
  booking,
  userId,
  className,
}: {
  booking: UserBooking;
  userId: string;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState(false);

  const start = new Date(booking.start_time);
  const end = new Date(booking.end_time);
  const isPaid =
    booking.payment_status === "PAID" && Number(booking.amount_paid_paise ?? 0) > 0;
  const refundEstimate = isPaid
    ? estimateRefundForDisplay({
        amount_paid_paise: booking.amount_paid_paise,
        entry_verified_at: booking.entry_verified_at,
        start_time: booking.start_time,
      })
    : null;
  const cancellable = canCancel(booking.status, start, new Date(), {
    paid: isPaid,
    parkingStatus: booking.parking_status,
  });
  const listing = booking.listing;
  const shownStatus = displayStatus(booking);
  const canPay =
    booking.status === "PENDING" &&
    (booking.payment_status === "REQUIRES_PAYMENT" || booking.payment_status === "FAILED") &&
    hasActivePaymentWindow(booking);
  const qrAvailable =
    booking.payment_status === "PAID" &&
    booking.parking_status !== "EXITED" &&
    (booking.status === "CONFIRMED" || booking.parking_status === "PARKED");

  const cancel = useMutation({
    mutationFn: async () => {
      if (isPaid) {
        return cancelBookingWithRefund({
          bookingId: booking.id,
          reason: "Customer cancelled booking",
        });
      }
      return cancelBooking({ userId, bookingId: booking.id });
    },
    onSuccess: () => {
      setCancelOpen(false);
      toast.success(
        isPaid
          ? "Booking cancelled. Your refund request has been submitted."
          : "Booking cancelled.",
      );
      void queryClient.invalidateQueries({ queryKey: ["user-bookings", userId] });
    },
    onError: (error) => {
      toast.error(isPaid ? refundErrorMessage(error) : cancelBookingErrorMessage(error));
    },
  });

  async function handlePayNow() {
    if (paymentBusy) return;
    setPaymentBusy(true);
    try {
      const result: any = await createPaymentOrderFn({ data: { bookingId: booking.id } } as any);
      if (result.kind === "paid") {
        toast.success("Payment already confirmed.");
        void queryClient.invalidateQueries({ queryKey: ["user-bookings", userId] });
        return;
      }
      if (result.kind !== "order") {
        toast.error(result.reason || "Payment is not available right now.");
        void queryClient.invalidateQueries({ queryKey: ["user-bookings", userId] });
        return;
      }
      await loadRazorpay();
      const rzp = new (window as any).Razorpay({
        key: result.order.keyId,
        amount: result.order.amountPaise,
        currency: result.order.currency || "INR",
        name: "SmartPark",
        description: listing?.title || "Parking booking",
        order_id: result.order.orderId,
        config: {
          display: {
            hide: [
              {
                method: "upi",
                flows: ["collect"],
              },
            ],
          },
        },
        handler: async (response: any) => {
          try {
            await verifyPaymentFn({
              data: {
                bookingId: booking.id,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              },
            } as any);
            toast.success("Payment verified. Booking confirmed.");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Payment verification failed");
          } finally {
            void queryClient.invalidateQueries({ queryKey: ["user-bookings", userId] });
          }
        },
        modal: {
          ondismiss: () => {
            void getPaymentStatusFn({ data: { bookingId: booking.id } } as any)
              .catch(() => null)
              .finally(
                () => void queryClient.invalidateQueries({ queryKey: ["user-bookings", userId] }),
              );
          },
        },
        theme: { color: "#0f766e" },
      });
      rzp.open();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to start payment");
    } finally {
      setPaymentBusy(false);
    }
  }

  const title = listing?.title ?? "Parking listing unavailable";
  const location = listing
    ? `${listing.address}, ${listing.city}`
    : "This listing is no longer publicly visible.";

  return (
    <article className={cn("card-surface flex h-full flex-col gap-4 p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold text-navy">{title}</h2>
          <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{location}</span>
          </p>
        </div>
        <StatusBadge status={shownStatus} />
      </div>

      <dl className="grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CalendarDays className="size-3.5" aria-hidden /> Booking date
          </dt>
          <dd className="mt-1 font-semibold">{formatDate(start)}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Clock className="size-3.5" aria-hidden /> Time
          </dt>
          <dd className="mt-1 font-semibold">
            {formatTime(start)} – {formatTime(end)}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <ParkingSquare className="size-3.5" aria-hidden /> Space
          </dt>
          <dd className="mt-1 font-semibold">
            {booking.space ? `Space ${booking.space.space_number}` : "—"}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Car className="size-3.5" aria-hidden /> Vehicle
          </dt>
          <dd className="mt-1 font-semibold">
            {listing ? vehicleLabel[listing.vehicle_type] : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Vehicle registration</dt>
          <dd className="mt-1 font-mono text-xs font-semibold">
            {vehicleRegistrationLabel(booking.vehicle_registration)}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <ReceiptText className="size-3.5" aria-hidden /> Total payable
          </dt>
          <dd className="mt-1 font-semibold">
            {formatINR(
              (booking.total_payable_paise ?? Math.round(Number(booking.total_price) * 110)) / 100,
            )}
          </dd>
        </div>
        {isPaid && (
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Amount paid</dt>
            <dd className="mt-1 font-semibold">
              {formatINR((booking.amount_paid_paise ?? 0) / 100)}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Booking reference</dt>
          <dd className="mt-1 font-mono text-xs font-semibold" title={booking.id}>
            #{bookingReference(booking.id)}
          </dd>
        </div>
      </dl>

      {booking.refund && (
        <div className="rounded-xl border border-primary/15 bg-soft/50 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-navy">Refund</p>
            <StatusBadge status={booking.refund.status} />
          </div>
          <dl className="mt-2 grid gap-1.5">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Amount</dt>
              <dd className="text-right font-semibold">
                {formatINR(booking.refund.amount_paise / 100)} ({booking.refund.refund_percentage}%)
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Requested</dt>
              <dd className="text-right font-semibold">
                {formatDateTime(booking.refund.requested_at)}
              </dd>
            </div>
            {(booking.refund.processed_at || booking.refund.failed_at) && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">
                  {booking.refund.processed_at ? "Processed" : "Failed"}
                </dt>
                <dd className="text-right font-semibold">
                  {formatDateTime(booking.refund.processed_at ?? booking.refund.failed_at ?? "")}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Reference</dt>
              <dd className="break-all text-right font-mono text-xs font-semibold">
                {booking.refund.razorpay_refund_id ??
                  booking.refund.id.slice(0, 8).toUpperCase()}
              </dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            {refundStatusMessage(booking.refund) ?? refundStatusLabel(booking.refund.status)}
          </p>
        </div>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        {canPay && (
          <Button type="button" size="sm" onClick={handlePayNow} disabled={paymentBusy}>
            {paymentBusy ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <CreditCard aria-hidden />
            )}
            {paymentBusy ? "Processing…" : "Pay now"}
          </Button>
        )}
        {qrAvailable && (
          <Button type="button" size="sm" onClick={() => setQrOpen(true)}>
            <QrCode aria-hidden /> Entry QR
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={canPay || qrAvailable ? "outline" : "default"}
          onClick={() => setDetailsOpen(true)}
        >
          View details
        </Button>
        {listing && (
          <Button asChild size="sm" variant="outline">
            <Link to="/parking/$id" params={{ id: listing.id }}>
              View parking listing
            </Link>
          </Button>
        )}
        {cancellable && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-destructive hover:border-destructive/40 hover:bg-danger-soft hover:text-destructive"
            onClick={() => setCancelOpen(true)}
          >
            <XCircle aria-hidden /> Cancel booking
          </Button>
        )}
      </div>

      <Modal
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        title="Booking details"
        description={`Reference #${bookingReference(booking.id)}`}
        footer={
          <Button type="button" variant="outline" onClick={() => setDetailsOpen(false)}>
            Close
          </Button>
        }
      >
        <dl className="space-y-3 text-sm">
          <DetailRow label="Parking">{title}</DetailRow>
          <DetailRow label="Address">{location}</DetailRow>
          <DetailRow label="Space">
            {booking.space ? `Space ${booking.space.space_number}` : "—"}
          </DetailRow>
          <DetailRow label="Vehicle">
            {listing ? vehicleLabel[listing.vehicle_type] : "—"}
          </DetailRow>
          <DetailRow label="Vehicle registration">
            <span className="font-mono text-xs">
              {vehicleRegistrationLabel(booking.vehicle_registration)}
            </span>
          </DetailRow>
          <DetailRow label="Starts">{formatDateTime(start)}</DetailRow>
          <DetailRow label="Ends">{formatDateTime(end)}</DetailRow>
          <DetailRow label="Status">
            <StatusBadge status={shownStatus} />
          </DetailRow>
          <DetailRow label="Parking rent">
            {formatINR(
              (booking.rent_amount_paise ?? Math.round(Number(booking.total_price) * 100)) / 100,
            )}
          </DetailRow>
          <DetailRow label="SmartPark fee (10%)">
            {formatINR(
              (booking.platform_fee_paise ?? Math.round(Number(booking.total_price) * 10)) / 100,
            )}
          </DetailRow>
          <DetailRow label="Total payable">
            {formatINR(
              (booking.total_payable_paise ?? Math.round(Number(booking.total_price) * 110)) / 100,
            )}
          </DetailRow>
          {isPaid && (
            <DetailRow label="Amount paid">
              {formatINR((booking.amount_paid_paise ?? 0) / 100)}
            </DetailRow>
          )}
          {booking.refund && (
            <>
              <DetailRow label="Refund status">
                <StatusBadge status={booking.refund.status} />
              </DetailRow>
              <DetailRow label="Refund amount">
                {formatINR(booking.refund.amount_paise / 100)} ({booking.refund.refund_percentage}%)
              </DetailRow>
              <DetailRow label="Refund requested">
                {formatDateTime(booking.refund.requested_at)}
              </DetailRow>
              {(booking.refund.processed_at || booking.refund.failed_at) && (
                <DetailRow
                  label={booking.refund.processed_at ? "Refund processed" : "Refund failed"}
                >
                  {formatDateTime(booking.refund.processed_at ?? booking.refund.failed_at ?? "")}
                </DetailRow>
              )}
              <DetailRow label="Refund reference">
                <span className="break-all font-mono text-xs">
                  {booking.refund.razorpay_refund_id ?? booking.refund.id}
                </span>
              </DetailRow>
              {booking.refund.failure_reason && (
                <DetailRow label="Failure reason">
                  <span className="text-xs">{booking.refund.failure_reason}</span>
                </DetailRow>
              )}
            </>
          )}
          <DetailRow label="Booking reference">
            <span className="break-all font-mono text-xs">{booking.id}</span>
          </DetailRow>
        </dl>
      </Modal>

      <BookingQrModal
        bookingId={booking.id}
        reference={bookingReference(booking.id)}
        open={qrOpen}
        onOpenChange={setQrOpen}
      />

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isPaid ? "Cancel and request a refund?" : "Cancel this booking?"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <p>
                  This cancels your booking for {title} on {formatDate(start)}. This action can't
                  be undone.
                </p>
                {isPaid && refundEstimate && (
                  <div className="rounded-xl border bg-soft/60 p-3 text-left">
                    <p className="font-semibold text-navy">
                      Refund estimate: {refundEstimate.percentage}% of the amount paid
                    </p>
                    <dl className="mt-2 grid gap-1">
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Amount paid</dt>
                        <dd className="font-semibold">
                          {formatINR(refundEstimate.capturedPaise / 100)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">
                          Expected refund ({refundEstimate.percentage}%)
                        </dt>
                        <dd className="font-semibold">
                          {formatINR(refundEstimate.expectedPaise / 100)}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {refundEstimate.sessionStarted
                        ? "Your parking session has started, so the confirmed policy refunds 50% of the captured amount."
                        : "Your parking session has not started, so the confirmed policy refunds 100% of the captured amount."}{" "}
                      Refunds are returned to the original payment method by Razorpay; the amount is
                      recalculated securely on the server.
                    </p>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancel.isPending}>Keep booking</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              disabled={cancel.isPending}
              onClick={(event) => {
                event.preventDefault();
                cancel.mutate();
              }}
            >
              {cancel.isPending ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden />{" "}
                  {isPaid ? "Cancelling & requesting refund…" : "Cancelling…"}
                </>
              ) : isPaid ? (
                "Cancel and request refund"
              ) : (
                "Cancel booking"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

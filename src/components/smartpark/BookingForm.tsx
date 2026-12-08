import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CalendarClock,
  Car,
  CheckCircle2,
  CreditCard,
  Loader2,
  MapPin,
  ParkingSquare,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { computeTotal, formatINR } from "@/lib/booking";
import {
  bookingErrorMessage,
  busySpaceIds,
  createBooking,
  validateBookingForm,
  type BookingFieldErrors,
  type BusySlot,
} from "@/lib/bookings";
import {
  createPaymentOrderFn,
  getPaymentStatusFn,
  verifyPaymentFn,
  type BookingPaymentSnapshot,
} from "@/lib/payments";
import type { Booking, Listing, Space } from "@/lib/types";
import { normalizeVehicleRegistration, VEHICLE_REGISTRATION_PLACEHOLDER } from "@/lib/vehicle";
import { cn } from "@/lib/utils";

const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

const EMPTY_BUSY_IDS = new Set<string>();

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function toDatetimeLocalValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseDatetimeLocal(value: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateTime(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeFormatter.format(date);
}

function durationLabel(start: Date, end: Date): string {
  const minutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  if (rest === 0) return `${hours} hr${hours === 1 ? "" : "s"}`;
  return `${hours} hr${hours === 1 ? "" : "s"} ${rest} min`;
}

declare global {
  interface Window {
    Razorpay?: new (options: any) => { open: () => void };
  }
}

async function loadRazorpay() {
  if (typeof window === "undefined")
    throw new Error("Razorpay Checkout is only available in the browser");
  if (window.Razorpay) return;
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

function paymentStatusLabel(snapshot: BookingPaymentSnapshot | null) {
  if (!snapshot) return "Awaiting payment";
  switch (snapshot.uiState) {
    case "paid":
      return "Payment successful";
    case "processing":
      return "Payment processing";
    case "failed":
      return "Payment failed";
    case "expired":
      return "Booking expired";
    case "reconciliation_required":
      return "Payment requires reconciliation";
    default:
      return "Awaiting payment";
  }
}

function PaymentStateNotice({ snapshot }: { snapshot: BookingPaymentSnapshot | null }) {
  const state = snapshot?.uiState ?? "awaiting_payment";
  const tone =
    state === "paid"
      ? "border-success/40 bg-success-soft"
      : state === "failed" || state === "reconciliation_required" || state === "expired"
        ? "border-destructive/40 bg-danger-soft"
        : "border-warning/40 bg-warning/10";
  const text =
    state === "paid"
      ? "Payment verified by the server. Your booking is confirmed."
      : state === "processing"
        ? "Payment is being verified. Do not create a duplicate booking."
        : state === "failed"
          ? "Payment was not completed. You can retry while the booking hold is active."
          : state === "expired"
            ? "The payment hold has expired. Create a new booking to continue."
            : state === "reconciliation_required"
              ? "Payment needs reconciliation. Do not assume the booking is confirmed."
              : "Complete payment to confirm this booking. The booking is not confirmed until payment is verified.";
  return (
    <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${tone}`}>
      <p className="flex items-center gap-2 font-semibold">
        <CreditCard className="size-4" aria-hidden /> {paymentStatusLabel(snapshot)}
      </p>
      <p className="mt-1 text-muted-foreground">{text}</p>
    </div>
  );
}

export type BookingFormProps = {
  listing: Listing;
  spaces: Space[];
  busySlots: BusySlot[];
  userId: string;
  availabilityUnavailable?: boolean;
  onRefreshAvailability?: () => void;
};

export function BookingForm({
  listing,
  spaces,
  busySlots,
  userId,
  availabilityUnavailable = false,
  onRefreshAvailability,
}: BookingFormProps) {
  const [step, setStep] = useState<"details" | "review">("details");
  const [spaceId, setSpaceId] = useState("");
  const [startValue, setStartValue] = useState("");
  const [endValue, setEndValue] = useState("");
  const [vehicleValue, setVehicleValue] = useState("");
  const [errors, setErrors] = useState<BookingFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [payment, setPayment] = useState<BookingPaymentSnapshot | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [minimumValue] = useState(() => toDatetimeLocalValue(new Date()));
  const submittingRef = useRef(false);
  const paymentBusyRef = useRef(false);

  const start = parseDatetimeLocal(startValue);
  const end = parseDatetimeLocal(endValue);
  const selectedSpace = spaces.find((space) => space.id === spaceId) ?? null;
  const hasValidWindow = Boolean(start && end && end.getTime() > start.getTime());
  const conflictIds = hasValidWindow
    ? busySpaceIds(busySlots, start as Date, end as Date)
    : EMPTY_BUSY_IDS;
  const selectedConflict = Boolean(spaceId && conflictIds.has(spaceId));
  const rentTotal = hasValidWindow
    ? computeTotal(Number(listing.price), start as Date, end as Date, listing.price_unit)
    : null;
  const platformFee = rentTotal === null ? null : Math.round(rentTotal * 0.1 * 100) / 100;
  const payableTotal =
    rentTotal === null || platformFee === null
      ? null
      : Math.round((rentTotal + platformFee) * 100) / 100;

  function clearErrors(...keys: (keyof BookingFieldErrors)[]) {
    setErrors((previous) => {
      const next = { ...previous };
      for (const key of keys) delete next[key];
      return next;
    });
  }

  useEffect(() => {
    if (!booking?.id) return;
    if (
      payment?.uiState === "paid" ||
      payment?.uiState === "expired" ||
      payment?.uiState === "reconciliation_required"
    )
      return;
    let cancelled = false;
    const tick = async () => {
      try {
        const snapshot = await getPaymentStatusFn({ data: { bookingId: booking.id } } as any);
        if (!cancelled) setPayment(snapshot as BookingPaymentSnapshot);
      } catch {
        // ignore polling errors
      }
    };
    void tick();
    const id = window.setInterval(tick, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [booking?.id, payment?.uiState]);

  function handleContinue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    const nextErrors = validateBookingForm({
      spaceId,
      start,
      end,
      vehicleRegistration: vehicleValue,
    });
    if (!nextErrors.space && !nextErrors.start && !nextErrors.end && selectedConflict) {
      nextErrors.space =
        "This space is already booked for the selected time. Choose another space or time.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setStep("review");
  }

  async function handleCreateBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || booking) return;
    const nextErrors = validateBookingForm({
      spaceId,
      start,
      end,
      vehicleRegistration: vehicleValue,
    });
    if (!nextErrors.space && !nextErrors.start && !nextErrors.end && selectedConflict) {
      nextErrors.space =
        "This space is already booked for the selected time. Choose another space or time.";
    }
    if (Object.keys(nextErrors).length > 0 || !start || !end) {
      setErrors(nextErrors);
      setStep("details");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createBooking({
        userId,
        spaceId,
        start,
        end,
        vehicleRegistration: normalizeVehicleRegistration(vehicleValue),
      });
      setBooking(created);
      const rentAmountPaise =
        created.rent_amount_paise ?? Math.round(Number(created.total_price) * 100);
      const platformFeePaise =
        created.platform_fee_paise ?? Math.round(Number(created.total_price) * 10);
      const totalPayablePaise = created.total_payable_paise ?? rentAmountPaise + platformFeePaise;
      setPayment({
        bookingId: created.id,
        userId,
        status: created.status,
        paymentStatus: created.payment_status ?? "REQUIRES_PAYMENT",
        razorpayOrderId: created.razorpay_order_id ?? null,
        razorpayPaymentId: created.razorpay_payment_id ?? null,
        amountPaidPaise: created.amount_paid_paise ?? null,
        rentAmountPaise,
        platformFeePaise,
        totalPayablePaise,
        paymentExpiresAt: created.payment_expires_at ?? null,
        paidAt: created.paid_at ?? null,
        updatedAt: created.updated_at ?? created.created_at,
        uiState: "awaiting_payment",
      });
    } catch (error) {
      setSubmitError(bookingErrorMessage(error));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
    onRefreshAvailability?.();
  }

  async function handlePay() {
    if (!booking || paymentBusyRef.current) return;
    paymentBusyRef.current = true;
    setPaymentBusy(true);
    setSubmitError(null);
    try {
      const result = (await createPaymentOrderFn({
        data: { bookingId: booking.id },
      } as any)) as any;
      if (result.kind === "paid") {
        setPayment(result.booking);
        return;
      }
      if (result.kind === "expired") {
        setPayment(result.booking);
        setSubmitError("The payment window has expired. Please create a new booking.");
        return;
      }
      if (result.kind === "reconciliation_required") {
        setPayment(result.booking);
        setSubmitError("This payment requires reconciliation. Please contact support.");
        return;
      }
      if (result.kind === "in_progress" || result.kind === "unavailable") {
        if (result.booking) setPayment(result.booking);
        setSubmitError(result.reason || "Payment is not available right now.");
        return;
      }

      const order = result.order;
      setPayment(result.booking as BookingPaymentSnapshot);
      await loadRazorpay();
      if (!window.Razorpay) throw new Error("Razorpay Checkout is unavailable");

      await new Promise<void>((resolve) => {
        const rzp = new window.Razorpay!({
          key: order.keyId,
          amount: order.amountPaise,
          currency: order.currency || "INR",
          name: "SmartPark",
          description: listing.title,
          order_id: order.orderId,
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
              setPayment((p) => (p ? { ...p, uiState: "processing" } : p));
              const verified = (await verifyPaymentFn({
                data: {
                  bookingId: booking.id,
                  razorpayOrderId: response.razorpay_order_id,
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpaySignature: response.razorpay_signature,
                },
              } as any)) as BookingPaymentSnapshot;
              setPayment(verified);
            } catch (err) {
              setSubmitError(err instanceof Error ? err.message : "Payment verification failed");
              try {
                const latest = (await getPaymentStatusFn({
                  data: { bookingId: booking.id },
                } as any)) as BookingPaymentSnapshot;
                setPayment(latest);
              } catch {
                /* ignore */
              }
            } finally {
              resolve();
            }
          },
          modal: {
            ondismiss: async () => {
              try {
                const latest = (await getPaymentStatusFn({
                  data: { bookingId: booking.id },
                } as any)) as BookingPaymentSnapshot;
                setPayment(latest);
              } catch {
                /* ignore */
              }
              resolve();
            },
          },
          theme: { color: "#0f766e" },
        });
        rzp.open();
      });
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Unable to start payment");
    } finally {
      paymentBusyRef.current = false;
      setPaymentBusy(false);
      onRefreshAvailability?.();
    }
  }

  if (booking) {
    const confirmedSpace = spaces.find((space) => space.id === booking.space_id);
    const isPaid = payment?.uiState === "paid";
    const isExpired = payment?.uiState === "expired";
    const isRecon = payment?.uiState === "reconciliation_required";
    return (
      <div className="card-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`grid size-11 place-items-center rounded-2xl ${isPaid ? "bg-success-soft text-success" : "bg-warning/10 text-warning"}`}
          >
            {isPaid ? (
              <CheckCircle2 className="size-6" aria-hidden />
            ) : (
              <CreditCard className="size-6" aria-hidden />
            )}
          </span>
          <div>
            <h2 className="text-xl font-extrabold text-navy">
              {isPaid ? "Booking confirmed" : "Booking created"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isPaid
                ? "Payment verified and booking confirmed in the database."
                : "Complete payment before the hold expires."}
            </p>
          </div>
          <StatusBadge
            status={isPaid ? "CONFIRMED" : (booking as any).status}
            className="ml-auto"
          />
        </div>

        <dl className="mt-6 space-y-3 border-t pt-6 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Booking ID</dt>
            <dd className="break-all text-right font-mono text-xs font-semibold">{booking.id}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Parking</dt>
            <dd className="text-right font-semibold">{listing.title}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Space</dt>
            <dd className="text-right font-semibold">
              {confirmedSpace ? `Space ${confirmedSpace.space_number}` : booking.space_id}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Vehicle registration</dt>
            <dd className="text-right font-mono font-semibold">
              {booking.vehicle_registration ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">From</dt>
            <dd className="text-right font-semibold">{formatDateTime(booking.start_time)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Until</dt>
            <dd className="text-right font-semibold">{formatDateTime(booking.end_time)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Parking rent</dt>
            <dd className="text-right font-semibold">
              {formatINR(
                (payment?.rentAmountPaise ?? Math.round(Number(booking.total_price) * 100)) / 100,
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">SmartPark fee (10%)</dt>
            <dd className="text-right font-semibold">
              {formatINR(
                (payment?.platformFeePaise ?? Math.round(Number(booking.total_price) * 10)) / 100,
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-t pt-3 text-base">
            <dt className="font-semibold">Total payable</dt>
            <dd className="font-display font-extrabold text-navy">
              {formatINR(
                (payment?.totalPayablePaise ?? Math.round(Number(booking.total_price) * 110)) / 100,
              )}
            </dd>
          </div>
        </dl>

        <div className="mt-6">
          <PaymentStateNotice snapshot={payment} />
        </div>
        {submitError && (
          <div
            role="alert"
            className="mt-4 flex gap-2 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
            <span>{submitError}</span>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {!isPaid && !isExpired && !isRecon && (
            <Button type="button" className="sm:flex-1" onClick={handlePay} disabled={paymentBusy}>
              {paymentBusy ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden /> Processing…
                </>
              ) : (
                "Pay now"
              )}
            </Button>
          )}
          {!isPaid && (
            <Button
              type="button"
              variant="outline"
              className="sm:flex-1"
              onClick={() =>
                getPaymentStatusFn({ data: { bookingId: booking.id } } as any)
                  .then((s: any) => setPayment(s))
                  .catch(() => {})
              }
            >
              <RefreshCw aria-hidden /> Refresh status
            </Button>
          )}
          <Button asChild variant={isPaid ? "default" : "outline"} className="sm:flex-1">
            <Link to="/bookings">View my bookings</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (step === "review" && start && end && selectedSpace) {
    return (
      <form onSubmit={handleCreateBooking} className="card-surface p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Step 2 of 2</p>
        <h2 className="mt-1 text-xl font-extrabold text-navy">Review your booking</h2>

        <dl className="mt-5 space-y-3 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Parking</dt>
            <dd className="text-right font-semibold">{listing.title}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Address</dt>
            <dd className="text-right font-semibold">
              {listing.address}, {listing.city}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Space</dt>
            <dd className="text-right font-semibold">Space {selectedSpace.space_number}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Vehicle registration</dt>
            <dd className="text-right font-mono font-semibold">
              {normalizeVehicleRegistration(vehicleValue)}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">From</dt>
            <dd className="text-right font-semibold">{formatDateTime(start)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Until</dt>
            <dd className="text-right font-semibold">{formatDateTime(end)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Duration</dt>
            <dd className="text-right font-semibold">{durationLabel(start, end)}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t pt-3">
            <dt className="text-muted-foreground">Parking rent</dt>
            <dd className="text-right font-semibold">
              {rentTotal === null ? "—" : formatINR(rentTotal)}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">SmartPark fee (10%)</dt>
            <dd className="text-right font-semibold">
              {platformFee === null ? "—" : formatINR(platformFee)}
            </dd>
          </div>
          <div className="flex justify-between gap-4 text-base">
            <dt className="font-semibold">Total payable</dt>
            <dd className="font-display font-extrabold text-navy">
              {payableTotal === null ? "—" : formatINR(payableTotal)}
            </dd>
          </div>
        </dl>

        <p className="mt-3 text-xs text-muted-foreground">
          The database confirms availability, rent, fee, and final payable amount. Payment is
          verified server-side before confirmation.
        </p>

        {submitError && (
          <div
            role="alert"
            className="mt-5 flex gap-2 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
            <span>{submitError}</span>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            className="sm:flex-1"
            disabled={isSubmitting}
            onClick={() => {
              setSubmitError(null);
              setStep("details");
            }}
          >
            Change details
          </Button>
          <Button type="submit" className="sm:flex-1" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="animate-spin" aria-hidden /> Creating booking…
              </>
            ) : (
              "Create booking & continue to payment"
            )}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleContinue} className="card-surface p-6 sm:p-8" noValidate>
      <p className="text-xs font-semibold uppercase tracking-wide text-primary">Step 1 of 2</p>
      <h2 className="mt-1 text-xl font-extrabold text-navy">Choose a space and time</h2>

      {availabilityUnavailable && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        >
          Live availability couldn't be loaded. The database will still reject conflicting bookings
          when you submit.
        </p>
      )}

      <fieldset className="mt-6" aria-describedby={errors.space ? "space-error" : undefined}>
        <legend className="text-sm font-semibold">Parking space</legend>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {spaces.map((space) => {
            const isBusy = conflictIds.has(space.id);
            const isSelected = spaceId === space.id;
            return (
              <label
                key={space.id}
                htmlFor={`space-${space.id}`}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 text-sm transition-colors",
                  isSelected ? "border-primary bg-soft" : "border-input hover:border-primary/40",
                  isBusy && "cursor-not-allowed opacity-60",
                )}
              >
                <input
                  id={`space-${space.id}`}
                  type="radio"
                  name="space"
                  value={space.id}
                  checked={isSelected}
                  disabled={isBusy}
                  onChange={() => {
                    setSpaceId(space.id);
                    clearErrors("space");
                    setSubmitError(null);
                  }}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block font-semibold">Space {space.space_number}</span>
                  <span
                    className={cn(
                      "block text-xs",
                      isBusy ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {isBusy ? "Booked for these times" : "Available"}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        {errors.space && (
          <p id="space-error" className="mt-2 text-sm font-medium text-destructive">
            {errors.space}
          </p>
        )}
      </fieldset>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="booking-start">Start time</Label>
          <Input
            id="booking-start"
            type="datetime-local"
            value={startValue}
            min={minimumValue}
            aria-invalid={Boolean(errors.start)}
            aria-describedby={errors.start ? "start-error" : undefined}
            onChange={(event) => {
              setStartValue(event.target.value);
              clearErrors("start", "end", "space");
              setSubmitError(null);
            }}
          />
          {errors.start && (
            <p id="start-error" className="text-sm font-medium text-destructive">
              {errors.start}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="booking-end">End time</Label>
          <Input
            id="booking-end"
            type="datetime-local"
            value={endValue}
            min={startValue || minimumValue}
            aria-invalid={Boolean(errors.end)}
            aria-describedby={errors.end ? "end-error" : undefined}
            onChange={(event) => {
              setEndValue(event.target.value);
              clearErrors("end", "space");
              setSubmitError(null);
            }}
          />
          {errors.end && (
            <p id="end-error" className="text-sm font-medium text-destructive">
              {errors.end}
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 space-y-2">
        <Label htmlFor="booking-vehicle" className="flex items-center gap-1.5">
          <Car className="size-4 text-muted-foreground" aria-hidden /> Vehicle registration number
        </Label>
        <Input
          id="booking-vehicle"
          value={vehicleValue}
          placeholder={VEHICLE_REGISTRATION_PLACEHOLDER}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={24}
          aria-invalid={Boolean(errors.vehicle)}
          aria-describedby={errors.vehicle ? "vehicle-error" : "vehicle-help"}
          onChange={(event) => {
            setVehicleValue(event.target.value);
            clearErrors("vehicle");
            setSubmitError(null);
          }}
          onBlur={() => setVehicleValue((value) => normalizeVehicleRegistration(value))}
          className="font-mono uppercase"
        />
        {errors.vehicle ? (
          <p id="vehicle-error" className="text-sm font-medium text-destructive">
            {errors.vehicle}
          </p>
        ) : (
          <p id="vehicle-help" className="text-xs text-muted-foreground">
            The guard will match this number against your vehicle at entry and exit.
          </p>
        )}
      </div>

      <div className="mt-5 space-y-2 rounded-xl bg-soft px-4 py-3 text-sm">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2 text-muted-foreground">
            <CalendarClock className="size-4" aria-hidden />
            {hasValidWindow && start && end ? durationLabel(start, end) : "Choose your times"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Parking rent</span>
          <span className="font-semibold">{rentTotal === null ? "—" : formatINR(rentTotal)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">SmartPark fee (10%)</span>
          <span className="font-semibold">
            {platformFee === null ? "—" : formatINR(platformFee)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t pt-2">
          <span className="font-semibold">Total payable</span>
          <span className="font-display text-lg font-extrabold text-navy">
            {payableTotal === null ? "—" : formatINR(payableTotal)}
          </span>
        </div>
      </div>

      <p className="mt-2 text-xs text-muted-foreground">
        Estimate only. The database sets the final authoritative rent, fee, and payable amount.
      </p>

      {selectedConflict && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
        >
          {selectedSpace ? `Space ${selectedSpace.space_number} is` : "This space is"} already
          booked for the selected time. Choose another space or time.
        </p>
      )}

      <Button type="submit" size="lg" className="mt-6 w-full">
        Continue to review
      </Button>
    </form>
  );
}

export function BookingListingSummary({
  listing,
  spaceCount,
}: {
  listing: Listing;
  spaceCount: number;
}) {
  return (
    <aside className="card-surface h-fit p-6 lg:sticky lg:top-24">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-soft text-primary">
          <ParkingSquare className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-bold text-navy">{listing.title}</h2>
          <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {listing.address},{" "}
            {listing.city}
          </p>
        </div>
      </div>
      <dl className="mt-5 space-y-2 border-t pt-5 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Price</dt>
          <dd className="font-semibold">
            {formatINR(Number(listing.price))} / {listing.price_unit.toLowerCase()}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Bookable spaces</dt>
          <dd className="font-semibold">{spaceCount}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs text-muted-foreground">
        Availability and final amount are confirmed by the database. Payment is verified server-side
        before booking confirmation.
      </p>
    </aside>
  );
}

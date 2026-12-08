import { useCallback, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Car,
  CheckCircle2,
  ClipboardPaste,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  ParkingSquare,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { GuardGuard } from "@/components/smartpark/GuardGuard";
import { QrScanner } from "@/components/smartpark/QrScanner";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { EmptyState, LoadingState, PageHeader, StatCard } from "@/components/smartpark/States";
import {
  GUARD_ACTIVITY_KEY,
  GUARD_STATS_KEY,
  guardActivityQuery,
  guardErrorMessage,
  guardStatsQuery,
  inspectBookingQr,
  verifyBookingQr,
  type GuardScanResult,
} from "@/lib/guard";
import { vehicleRegistrationLabel } from "@/lib/vehicle";
import { useBookingsRealtime } from "@/lib/realtime";

const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});
const timeFormatter = new Intl.DateTimeFormat("en-IN", { timeStyle: "short" });

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormatter.format(date);
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : timeFormatter.format(date);
}

function actionLabel(action: string | null) {
  if (action === "ENTRY") return "Record entry";
  if (action === "EXIT") return "Record exit";
  return null;
}

export function GuardDashboard() {
  return (
    <GuardGuard>
      {(userId) => (
        <div className="container-page py-8 sm:py-10">
          <GuardDashboardContent userId={userId} />
        </div>
      )}
    </GuardGuard>
  );
}

export function GuardDashboardContent({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const stats = useQuery(guardStatsQuery(userId));
  const activity = useQuery(guardActivityQuery(userId, 25));

  const [manualToken, setManualToken] = useState("");
  const [scannerKey, setScannerKey] = useState(0);
  const [token, setToken] = useState("");
  const [result, setResult] = useState<GuardScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [verifying, setVerifying] = useState<"ENTRY" | "EXIT" | null>(null);
  const inspectingRef = useRef(false);

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [GUARD_STATS_KEY, userId] }),
      queryClient.invalidateQueries({ queryKey: [GUARD_ACTIVITY_KEY, userId] }),
    ]);
  }, [queryClient, userId]);

  useBookingsRealtime(`guard-bookings-${userId}`, () => void refresh());

  const inspect = useCallback(async (value: string) => {
    const cleaned = value.trim();
    if (!cleaned || inspectingRef.current) return;
    inspectingRef.current = true;
    setInspecting(true);
    setError(null);
    setSuccess(null);
    setResult(null);
    setToken(cleaned);
    try {
      const next = await inspectBookingQr(cleaned);
      setResult(next);
    } catch (caught) {
      setError(guardErrorMessage(caught));
    } finally {
      inspectingRef.current = false;
      setInspecting(false);
    }
  }, []);

  const handleDetected = useCallback(
    (value: string) => {
      setManualToken(value);
      void inspect(value);
    },
    [inspect],
  );

  async function handleManualSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await inspect(manualToken);
  }

  async function record(action: "ENTRY" | "EXIT") {
    if (verifying) return;
    setVerifying(action);
    setError(null);
    setSuccess(null);
    try {
      const updated = await verifyBookingQr(token, action);
      setResult(updated);
      setSuccess(updated.message);
      await refresh();
    } catch (caught) {
      setError(guardErrorMessage(caught));
    } finally {
      setVerifying(null);
    }
  }

  function reset() {
    setManualToken("");
    setToken("");
    setResult(null);
    setError(null);
    setSuccess(null);
    setScannerKey((key) => key + 1);
  }

  const statValues = stats.data ?? { today_entries: 0, currently_parked: 0, today_exits: 0 };
  const activityRows = activity.data ?? [];

  return (
    <>
      <PageHeader
        title="Guard verification"
        description="Verify customer booking QR codes and record vehicle entry and exit."
        action={
          <Button type="button" variant="outline" onClick={() => void refresh()}>
            <RefreshCw aria-hidden /> Refresh
          </Button>
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={LogIn}
          label="Today's entries"
          value={stats.isPending ? "…" : stats.isError ? "—" : statValues.today_entries}
        />
        <StatCard
          icon={Car}
          label="Currently parked"
          value={stats.isPending ? "…" : stats.isError ? "—" : statValues.currently_parked}
          hint="Vehicles you recorded that have not exited"
        />
        <StatCard
          icon={LogOut}
          label="Today's exits"
          value={stats.isPending ? "…" : stats.isError ? "—" : statValues.today_exits}
        />
      </div>

      {stats.isError && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
        >
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          <span className="flex-1">{stats.error.message}</span>
          <Button size="sm" variant="outline" onClick={() => stats.refetch()}>
            Retry
          </Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card-surface p-5 sm:p-6" aria-labelledby="scanner-heading">
          <h2 id="scanner-heading" className="flex items-center gap-2 text-lg font-bold text-navy">
            <ShieldCheck className="size-5 text-primary" aria-hidden /> Scan a booking QR
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Scans are checked on the server before any entry or exit is recorded.
          </p>

          <div className="mt-5">
            <QrScanner
              key={scannerKey}
              onDetected={handleDetected}
              disabled={inspecting || Boolean(verifying)}
            />
          </div>

          <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or enter manually{" "}
            <span className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={handleManualSubmit} className="space-y-2">
            <Label htmlFor="manual-token" className="flex items-center gap-1.5">
              <ClipboardPaste className="size-4 text-muted-foreground" aria-hidden /> Booking code
            </Label>
            <textarea
              id="manual-token"
              value={manualToken}
              onChange={(event) => setManualToken(event.target.value)}
              rows={3}
              spellCheck={false}
              className="w-full resize-none rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="Paste the full SmartPark entry code shown in the customer's app"
            />
            <Button type="submit" className="w-full" disabled={inspecting || !manualToken.trim()}>
              {inspecting ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden /> Looking up…
                </>
              ) : (
                "Look up booking"
              )}
            </Button>
          </form>
        </section>

        <section className="card-surface p-5 sm:p-6" aria-labelledby="result-heading">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="result-heading" className="text-lg font-bold text-navy">
                Verification result
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Confirm the vehicle and booking before recording a movement.
              </p>
            </div>
            {(result || error) && (
              <Button type="button" size="sm" variant="ghost" onClick={reset}>
                Clear
              </Button>
            )}
          </div>

          {inspecting && <LoadingState label="Checking this QR code…" />}

          {!inspecting && !result && !error && (
            <div className="mt-6">
              <EmptyState
                icon={ParkingSquare}
                title="No booking selected"
                description="Scan a QR code or paste its code to see the booking details."
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-5 flex gap-2 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="mt-5 flex gap-2 rounded-xl border border-success/40 bg-success-soft px-4 py-3 text-sm"
            >
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span>{success}</span>
            </div>
          )}

          {result && !inspecting && (
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-semibold text-muted-foreground">
                    #{result.booking_reference}
                  </p>
                  <p className="text-lg font-bold text-navy">{result.customer_name}</p>
                </div>
                <StatusBadge status={result.parking_status} />
              </div>

              <div className="rounded-2xl border-2 border-primary/25 bg-primary/5 px-4 py-3">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <Car className="size-4" aria-hidden /> Vehicle registration
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold tracking-wide text-navy">
                  {vehicleRegistrationLabel(result.vehicle_registration)}
                </p>
              </div>

              <dl className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Parking</dt>
                  <dd className="text-right font-semibold">{result.listing_title}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="flex items-center gap-1 text-muted-foreground">
                    <MapPin className="size-3.5" aria-hidden /> Address
                  </dt>
                  <dd className="text-right font-semibold">
                    {result.listing_address}, {result.listing_city}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Space</dt>
                  <dd className="text-right font-semibold">Space {result.space_number}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Booking</dt>
                  <dd className="text-right font-semibold">
                    {formatTime(result.start_time)} – {formatTime(result.end_time)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Date</dt>
                  <dd className="text-right font-semibold">{formatDateTime(result.start_time)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Payment</dt>
                  <dd className="text-right">
                    <StatusBadge status={result.payment_status} />
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Entry recorded</dt>
                  <dd className="text-right font-semibold">
                    {formatDateTime(result.entry_verified_at)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Exit recorded</dt>
                  <dd className="text-right font-semibold">
                    {formatDateTime(result.exit_verified_at)}
                  </dd>
                </div>
              </dl>

              <p className="rounded-xl bg-soft px-4 py-3 text-sm">{result.message}</p>

              {result.action && (
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => void record(result.action as "ENTRY" | "EXIT")}
                  disabled={Boolean(verifying)}
                >
                  {verifying ? (
                    <>
                      <Loader2 className="animate-spin" aria-hidden /> Recording…
                    </>
                  ) : result.action === "ENTRY" ? (
                    <>
                      <ArrowDownToLine aria-hidden /> {actionLabel(result.action)}
                    </>
                  ) : (
                    <>
                      <ArrowUpFromLine aria-hidden /> {actionLabel(result.action)}
                    </>
                  )}
                </Button>
              )}

              {!result.action && !success && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <AlertTriangle className="size-3.5" aria-hidden /> No entry or exit action is
                  available for this booking.
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="mt-8" aria-labelledby="activity-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="activity-heading" className="text-lg font-bold text-navy">
              Your recent activity
            </h2>
            <p className="text-sm text-muted-foreground">
              Entries and exits you recorded, newest first.
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void activity.refetch()}>
            <RefreshCw aria-hidden /> Refresh
          </Button>
        </div>

        {activity.isPending ? (
          <LoadingState label="Loading your activity…" />
        ) : activity.isError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
          >
            <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
            <span className="flex-1">{activity.error.message}</span>
            <Button size="sm" variant="outline" onClick={() => activity.refetch()}>
              Retry
            </Button>
          </div>
        ) : activityRows.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No entries or exits yet"
            description="Your recorded vehicle movements will appear here."
          />
        ) : (
          <ul className="grid gap-3">
            {activityRows.map((item, index) => (
              <li
                key={`${item.booking_id}-${item.action}-${item.occurred_at}-${index}`}
                className="card-surface flex flex-wrap items-center gap-4 p-4"
              >
                <span
                  className={`grid size-10 shrink-0 place-items-center rounded-xl ${item.action === "ENTRY" ? "bg-success-soft text-success" : "bg-soft text-navy"}`}
                >
                  {item.action === "ENTRY" ? (
                    <ArrowDownToLine className="size-5" aria-hidden />
                  ) : (
                    <ArrowUpFromLine className="size-5" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-navy">{item.customer_name}</p>
                    <span className="font-mono text-xs font-semibold text-muted-foreground">
                      #{item.booking_reference}
                    </span>
                    <StatusBadge
                      status={item.action}
                      label={item.action === "ENTRY" ? "Entry" : "Exit"}
                    />
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {vehicleRegistrationLabel(item.vehicle_registration)} · {item.listing_title} ·
                    Space {item.space_number}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {item.listing_address}, {item.listing_city}
                  </p>
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  <p className="font-semibold text-navy">{formatDateTime(item.occurred_at)}</p>
                  <p className="mt-1">
                    <StatusBadge status={item.parking_status} />
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowDownToLine,
  ArrowUpFromLine,
  Car,
  CheckCircle2,
  LogIn,
  LogOut,
  MapPin,
  ParkingSquare,
  RefreshCw,
  Search,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatINR } from "@/lib/booking";
import { OwnerGuard } from "@/components/smartpark/OwnerGuard";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { EmptyState, LoadingState, PageHeader, StatCard } from "@/components/smartpark/States";
import {
  OWNER_ACTIVITY_KEY,
  OWNER_ACTIVITY_STATS_KEY,
  ownerActivityQuery,
  ownerActivityStatsQuery,
  type OwnerParkingActivity,
} from "@/lib/ownerActivity";
import { vehicleRegistrationLabel } from "@/lib/vehicle";
import { useBookingsRealtime } from "@/lib/realtime";

const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormatter.format(date);
}

function isToday(value: string | null | undefined) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

type ActivityFilter = "all" | "parked" | "today" | "exited";

const FILTERS: { value: ActivityFilter; label: string }[] = [
  { value: "all", label: "All activity" },
  { value: "parked", label: "Currently parked" },
  { value: "today", label: "Today" },
  { value: "exited", label: "Exited" },
];

export function OwnerActivity() {
  return (
    <OwnerGuard>
      {(userId) => (
        <div className="container-page py-8 sm:py-10">
          <OwnerActivityContent userId={userId} />
        </div>
      )}
    </OwnerGuard>
  );
}

export function OwnerActivityContent({ userId }: { userId: string }) {
  const stats = useQuery(ownerActivityStatsQuery(userId));
  const activity = useQuery(ownerActivityQuery(userId, 200));
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [search, setSearch] = useState("");

  useBookingsRealtime(`owner-bookings-${userId}`, () => {
    void queryClient.invalidateQueries({ queryKey: [OWNER_ACTIVITY_STATS_KEY, userId] });
    void queryClient.invalidateQueries({ queryKey: [OWNER_ACTIVITY_KEY, userId] });
  });

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (activity.data ?? []).filter((row) => {
      if (filter === "parked" && row.parking_status !== "PARKED") return false;
      if (filter === "exited" && row.parking_status !== "EXITED") return false;
      if (filter === "today" && !isToday(row.entry_verified_at) && !isToday(row.exit_verified_at)) {
        return false;
      }
      if (!query) return true;
      return [
        row.vehicle_registration,
        row.booking_reference,
        row.customer_name,
        row.listing_title,
        row.listing_city,
        row.entry_guard_name,
        row.exit_guard_name,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [activity.data, filter, search]);

  const statValues = stats.data ?? { today_entries: 0, currently_parked: 0, today_exits: 0 };

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
        <Link to="/owner">
          <ArrowLeft aria-hidden /> Owner dashboard
        </Link>
      </Button>

      <PageHeader
        title="Parking activity"
        description="Entry and exit records for vehicles using your parking listings."
        action={
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void stats.refetch();
              void activity.refetch();
            }}
          >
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
          hint="Vehicles that have entered but not exited"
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

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter parking activity">
          {FILTERS.map((item) => (
            <Button
              key={item.value}
              type="button"
              size="sm"
              variant={filter === item.value ? "default" : "outline"}
              aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <div className="relative w-full lg:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search registration, reference or guard"
            aria-label="Search parking activity"
            className="pl-9"
          />
        </div>
      </div>

      {activity.isPending ? (
        <LoadingState label="Loading parking activity…" />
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
      ) : rows.length === 0 ? (
        <EmptyState
          icon={ParkingSquare}
          title={
            (activity.data ?? []).length === 0 ? "No parking activity yet" : "No matching activity"
          }
          description={
            (activity.data ?? []).length === 0
              ? "When a guard records entry or exit for one of your listings, it will appear here."
              : "Try a different filter or search term."
          }
        />
      ) : (
        <ul className="grid gap-4">
          {rows.map((row) => (
            <ActivityCard key={row.booking_id} row={row} />
          ))}
        </ul>
      )}
    </>
  );
}

function ActivityCard({ row }: { row: OwnerParkingActivity }) {
  return (
    <li className="card-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-xs font-semibold text-muted-foreground">
              #{row.booking_reference}
            </p>
            <StatusBadge status={row.parking_status} />
            <StatusBadge status={row.booking_status} />
            <StatusBadge status={row.payment_status} />
            {row.refund_status && <StatusBadge status={row.refund_status} />}
          </div>
          <h2 className="mt-1 text-lg font-bold text-navy">{row.customer_name}</h2>
          <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">
              {row.listing_title} · {row.listing_address}, {row.listing_city}
            </span>
          </p>
        </div>
        <div className="rounded-xl border-2 border-primary/20 bg-primary/5 px-3 py-2 text-right">
          <p className="flex items-center justify-end gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Car className="size-3.5" aria-hidden /> Registration
          </p>
          <p className="mt-0.5 font-mono text-lg font-extrabold tracking-wide text-navy">
            {vehicleRegistrationLabel(row.vehicle_registration)}
          </p>
        </div>
      </div>

      <dl className="mt-4 grid gap-3 border-y py-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Space</dt>
          <dd className="mt-0.5 font-semibold">Space {row.space_number}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Booked window</dt>
          <dd className="mt-0.5 font-semibold">
            {formatDateTime(row.start_time)} – {formatDateTime(row.end_time)}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Amount paid</dt>
          <dd className="mt-0.5 font-semibold">
            {row.amount_paid_paise != null ? formatINR(row.amount_paid_paise / 100) : "—"}
          </dd>
        </div>
        {row.refund_status && (
          <div>
            <dt className="text-xs font-medium text-muted-foreground">Refund</dt>
            <dd className="mt-0.5 font-semibold">
              {row.refund_amount_paise != null
                ? `${formatINR(row.refund_amount_paise / 100)} (${row.refund_percentage ?? 0}%)`
                : "—"}
            </dd>
            <dd className="text-xs text-muted-foreground">
              Requested {formatDateTime(row.refund_requested_at)}
              {row.refund_processed_at ? ` · Processed ${formatDateTime(row.refund_processed_at)}` : ""}
            </dd>
            {row.refund_reference && (
              <dd className="break-all font-mono text-[11px] text-muted-foreground">
                {row.refund_reference}
              </dd>
            )}
          </div>
        )}
        <div>
          <dt className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <ArrowDownToLine className="size-3.5" aria-hidden /> Entry
          </dt>
          <dd className="mt-0.5 font-semibold">{formatDateTime(row.entry_verified_at)}</dd>
          <dd className="text-xs text-muted-foreground">
            {row.entry_guard_name ? `Guard: ${row.entry_guard_name}` : "No entry recorded"}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <ArrowUpFromLine className="size-3.5" aria-hidden /> Exit
          </dt>
          <dd className="mt-0.5 font-semibold">{formatDateTime(row.exit_verified_at)}</dd>
          <dd className="text-xs text-muted-foreground">
            {row.exit_guard_name ? `Guard: ${row.exit_guard_name}` : "No exit recorded"}
          </dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {row.parking_status === "PARKED" && (
          <span className="inline-flex items-center gap-1 font-semibold text-success">
            <CheckCircle2 className="size-3.5" aria-hidden /> Vehicle currently parked
          </span>
        )}
        {row.parking_status === "NOT_ENTERED" && (
          <span className="inline-flex items-center gap-1 font-semibold text-warning">
            <AlertTriangle className="size-3.5" aria-hidden /> No entry yet
          </span>
        )}
        <span className="ml-auto">Last updated {formatDateTime(row.updated_at)}</span>
      </div>
    </li>
  );
}

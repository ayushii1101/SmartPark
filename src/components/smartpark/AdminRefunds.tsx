import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AdminGuard } from "@/components/smartpark/AdminGuard";
import { Modal } from "@/components/smartpark/Modal";
import { EmptyState, PageHeader, StatCard } from "@/components/smartpark/States";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { formatINR } from "@/lib/booking";
import {
  adminRefundEventsQuery,
  adminRefundsQuery,
  reconcileRefund,
  refundErrorMessage,
  refundStatusLabel,
  retryRefund,
  type AdminRefundRow,
  type RefundStatus,
} from "@/lib/refunds";

const REFUND_STATUSES: RefundStatus[] = ["PENDING", "PROCESSING", "PROCESSED", "FAILED"];

const selectCls =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormatter.format(date);
}

function canRetry(row: AdminRefundRow) {
  return row.status === "FAILED" && !row.reconciliation_required;
}

function canReconcile(row: AdminRefundRow) {
  return (
    row.reconciliation_required ||
    ((row.status === "PENDING" || row.status === "PROCESSING") && !row.razorpay_refund_id)
  );
}

type ConfirmAction = { kind: "retry" | "reconcile"; row: AdminRefundRow };

export function AdminRefunds() {
  return <AdminGuard>{() => <AdminRefundsContent />}</AdminGuard>;
}

function AdminRefundsContent() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<AdminRefundRow | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const refunds = useQuery(
    adminRefundsQuery({ status: status || null, search: search || null, limit: 100 }),
  );
  const events = useQuery(adminRefundEventsQuery(selected?.refund_id ?? ""));

  const refresh = () => {
    void refunds.refetch();
    if (selected) void events.refetch();
  };

  const retry = useMutation({
    mutationFn: (refundId: string) => retryRefund({ refundId }),
    onSuccess: (result) => {
      setConfirmAction(null);
      toast.success(
        `Retry submitted. Refund attempt #${result.attemptNo} is ${refundStatusLabel(result.status).toLowerCase()}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["admin-refunds"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-refund-events"] });
    },
    onError: (error) => toast.error(refundErrorMessage(error)),
  });

  const reconcile = useMutation({
    mutationFn: (refundId: string) => reconcileRefund({ refundId }),
    onSuccess: (result) => {
      setConfirmAction(null);
      toast.success(`Reconciled with Razorpay: ${refundStatusLabel(result.status)}.`);
      void queryClient.invalidateQueries({ queryKey: ["admin-refunds"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-refund-events"] });
    },
    onError: (error) => toast.error(refundErrorMessage(error)),
  });

  const rows = refunds.data ?? [];
  const counts = rows.reduce(
    (acc, row) => {
      acc.total += 1;
      if (row.status === "PENDING" || row.status === "PROCESSING") acc.pending += 1;
      if (row.status === "PROCESSED") acc.processed += 1;
      if (row.status === "FAILED") acc.failed += 1;
      if (row.reconciliation_required) acc.reconciliation += 1;
      return acc;
    },
    { total: 0, pending: 0, processed: 0, failed: 0, reconciliation: 0 },
  );

  const applySearch = (event: FormEvent) => {
    event.preventDefault();
    setSearch(searchDraft.trim());
  };

  const clearFilters = () => {
    setStatus("");
    setSearch("");
    setSearchDraft("");
  };

  const hasFilters = Boolean(status || search);

  return (
    <div className="container-page py-10">
      <PageHeader
        title="Refund management"
        description="View Razorpay refunds, inspect the immutable history, and safely retry or reconcile without changing amounts."
        action={
          <Button variant="outline" onClick={refresh} disabled={refunds.isFetching}>
            <RefreshCw className={refunds.isFetching ? "animate-spin" : undefined} aria-hidden />
            Refresh
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ShieldCheck} label="Refund records" value={counts.total} />
        <StatCard icon={Clock3} label="Pending / processing" value={counts.pending} />
        <StatCard icon={CheckCircle2} label="Processed" value={counts.processed} />
        <StatCard
          icon={AlertTriangle}
          label="Failed"
          value={counts.failed}
          hint={`${counts.reconciliation} need reconciliation`}
        />
      </div>

      <div className="card-surface mt-6 space-y-4 p-5">
        <form onSubmit={applySearch} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Label htmlFor="refund-search" className="sr-only">
              Search refunds
            </Label>
            <Input
              id="refund-search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search refund, booking, payment, refund id, customer or listing…"
              className="pl-9"
            />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="refund-status">Status</Label>
            <select
              id="refund-status"
              className={selectCls}
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              {REFUND_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {refundStatusLabel(value)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <Button type="button" variant="ghost" onClick={clearFilters} disabled={!hasFilters}>
              <X aria-hidden /> Clear filters
            </Button>
          </div>
        </div>
      </div>

      <section className="mt-6" aria-live="polite">
        {refunds.isPending ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Loading refunds…
          </div>
        ) : refunds.isError ? (
          <EmptyState
            icon={AlertTriangle}
            title="Couldn't load refunds"
            description={refundErrorMessage(refunds.error)}
            action={<Button onClick={() => refunds.refetch()}>Try again</Button>}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={hasFilters ? Search : ShieldCheck}
            title={hasFilters ? "No refunds match these filters" : "No refunds yet"}
            description={
              hasFilters
                ? "Try a different status or search term."
                : "Refunds appear here after a paid booking is cancelled."
            }
            action={
              hasFilters ? (
                <Button variant="outline" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <p className="mb-4 text-sm text-muted-foreground">
              Showing {rows.length} refund{rows.length === 1 ? "" : "s"} (latest 100)
            </p>
            <ul className="grid gap-4 xl:grid-cols-2">
              {rows.map((row) => (
                <li key={row.refund_id}>
                  <article className="card-surface flex h-full flex-col gap-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-soft px-2.5 py-1 font-mono text-xs font-semibold text-navy">
                          #{row.booking_reference}
                        </span>
                        <StatusBadge status={row.status} />
                        {row.reconciliation_required && (
                          <span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning">
                            Reconciliation required
                          </span>
                        )}
                      </div>
                      <p className="text-right text-sm font-bold text-navy">
                        {formatINR(row.amount_paise / 100)}
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          {row.refund_percentage}%
                        </span>
                      </p>
                    </div>

                    <div className="grid gap-1 text-sm">
                      <p className="font-semibold text-navy">{row.customer_name}</p>
                      <p className="text-muted-foreground">{row.listing_title}</p>
                      <p className="text-xs text-muted-foreground">
                        Paid {row.amount_paid_paise != null ? formatINR(row.amount_paid_paise / 100) : "—"} ·{" "}
                        {row.payment_status} · booking {row.booking_status}
                      </p>
                    </div>

                    <dl className="grid gap-1 border-t pt-3 text-xs text-muted-foreground">
                      <div className="flex justify-between gap-3">
                        <dt>Requested</dt>
                        <dd className="text-right font-medium text-foreground">
                          {formatDateTime(row.requested_at)} · {row.requested_by_name}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>Attempt</dt>
                        <dd className="text-right font-medium text-foreground">#{row.attempt_no}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>Razorpay refund</dt>
                        <dd className="break-all text-right font-mono">
                          {row.razorpay_refund_id ?? "not created"}
                        </dd>
                      </div>
                      {row.failure_reason && (
                        <div className="flex justify-between gap-3 text-destructive">
                          <dt>Failure</dt>
                          <dd className="text-right">{row.failure_reason}</dd>
                        </div>
                      )}
                    </dl>

                    <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelected(row)}
                      >
                        View history
                      </Button>
                      {canRetry(row) && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setConfirmAction({ kind: "retry", row })}
                        >
                          <RotateCcw aria-hidden /> Retry refund
                        </Button>
                      )}
                      {canReconcile(row) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmAction({ kind: "reconcile", row })}
                        >
                          <ShieldCheck aria-hidden /> Reconcile
                        </Button>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {selected && (
        <Modal
          open={Boolean(selected)}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
          title={`Refund #${selected.booking_reference}`}
          description={`${formatINR(selected.amount_paise / 100)} · ${selected.refund_percentage}% · ${refundStatusLabel(selected.status)}`}
          footer={
            <>
              {canRetry(selected) && (
                <Button
                  type="button"
                  onClick={() => setConfirmAction({ kind: "retry", row: selected })}
                >
                  <RotateCcw aria-hidden /> Retry refund
                </Button>
              )}
              {canReconcile(selected) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmAction({ kind: "reconcile", row: selected })}
                >
                  <ShieldCheck aria-hidden /> Reconcile
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>
                Close
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <dl className="grid gap-1.5">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Customer</dt>
                <dd className="text-right font-semibold">{selected.customer_name}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Listing</dt>
                <dd className="text-right font-semibold">{selected.listing_title}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Reason</dt>
                <dd className="text-right font-semibold">{selected.reason}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Razorpay payment</dt>
                <dd className="break-all text-right font-mono text-xs">
                  {selected.razorpay_payment_id}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Razorpay refund</dt>
                <dd className="break-all text-right font-mono text-xs">
                  {selected.razorpay_refund_id ?? "not created"}
                </dd>
              </div>
              {selected.failure_code && (
                <div className="flex justify-between gap-3 text-destructive">
                  <dt>Failure code</dt>
                  <dd className="text-right font-mono text-xs">{selected.failure_code}</dd>
                </div>
              )}
            </dl>

            <div className="border-t pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Immutable history
              </p>
              {events.isPending ? (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading history…
                </p>
              ) : events.isError ? (
                <div className="space-y-2 text-xs text-destructive">
                  <p>{refundErrorMessage(events.error)}</p>
                  <Button size="sm" variant="outline" onClick={() => events.refetch()}>
                    Retry history
                  </Button>
                </div>
              ) : (events.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No history recorded yet.</p>
              ) : (
                <ol className="space-y-2">
                  {(events.data ?? []).map((event) => (
                    <li
                      key={event.event_id}
                      className="rounded-lg border bg-soft/40 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-navy">{event.event_type}</span>
                        {event.status && <StatusBadge status={event.status} />}
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        {formatDateTime(event.created_at)} · {event.source}
                        {event.actor_name ? ` · ${event.actor_name}` : ""}
                      </p>
                      {event.amount_paise != null && (
                        <p className="text-muted-foreground">
                          Amount {formatINR(event.amount_paise / 100)}
                        </p>
                      )}
                      {event.razorpay_refund_id && (
                        <p className="break-all font-mono text-[11px] text-muted-foreground">
                          {event.razorpay_refund_id}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </Modal>
      )}

      {confirmAction && (
        <Modal
          open={Boolean(confirmAction)}
          onOpenChange={(open) => {
            if (!open) setConfirmAction(null);
          }}
          title={confirmAction.kind === "retry" ? "Retry this refund?" : "Reconcile with Razorpay?"}
          description={
            confirmAction.kind === "retry"
              ? `A new attempt for ${formatINR(confirmAction.row.amount_paise / 100)} will be created with the same server-calculated amount.`
              : "SmartPark will read the authoritative Razorpay status or safely replay the same idempotent request. No amount can be changed."
          }
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmAction(null)}
                disabled={retry.isPending || reconcile.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (confirmAction.kind === "retry") retry.mutate(confirmAction.row.refund_id);
                  else reconcile.mutate(confirmAction.row.refund_id);
                }}
                disabled={retry.isPending || reconcile.isPending}
              >
                {(retry.isPending || reconcile.isPending) && (
                  <Loader2 className="animate-spin" aria-hidden />
                )}
                {confirmAction.kind === "retry" ? "Retry refund" : "Reconcile"}
              </Button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">
            The server recomputes and validates every refund against the captured payment. The
            retry/reconciliation action is written to the immutable refund history.
          </p>
        </Modal>
      )}
    </div>
  );
}

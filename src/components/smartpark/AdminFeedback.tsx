import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Inbox,
  Loader2,
  MessageSquare,
  Search,
  Star,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { AdminGuard } from "@/components/smartpark/AdminGuard";
import { FeedbackAttachmentLink } from "@/components/smartpark/FeedbackAttachmentLink";
import { Modal } from "@/components/smartpark/Modal";
import { EmptyState, PageHeader, StatCard } from "@/components/smartpark/States";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import {
  FEEDBACK_ADMIN_LIMIT,
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_RATING_LABEL,
  FEEDBACK_RESPONSE_MAX,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABEL,
  adminFeedbackQuery,
  feedbackErrorMessage,
  feedbackStatsQuery,
  formatFeedbackDate,
  updateFeedbackAdmin,
  type AdminFeedbackFilters,
  type AdminFeedbackRow,
} from "@/lib/feedback";
import type { FeedbackCategory, FeedbackStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const selectCls =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function RatingStars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {Array.from({ length: 5 }).map((_, index) => (
        <Star
          key={index}
          className={cn(
            "size-4",
            index < rating ? "fill-warning text-warning" : "text-muted-foreground/30",
          )}
          aria-hidden
        />
      ))}
    </span>
  );
}

function AdminFeedbackSkeleton() {
  return (
    <div role="status" aria-label="Loading feedback" className="space-y-4">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="card-surface space-y-3 p-5">
          <div className="flex justify-between gap-4">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-20" />
          </div>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
      <span className="sr-only">Loading feedback…</span>
    </div>
  );
}

function ManageFeedbackModal({
  feedback,
  adminId,
  onClose,
}: {
  feedback: AdminFeedbackRow;
  adminId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<FeedbackStatus>(feedback.status);
  const [response, setResponse] = useState(feedback.admin_response ?? "");

  const mutation = useMutation({
    mutationFn: () =>
      updateFeedbackAdmin(feedback.id, {
        status,
        adminResponse: response,
        respondedBy: adminId,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-feedback"] }),
        queryClient.invalidateQueries({ queryKey: ["feedback-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["my-feedback"] }),
      ]);
      toast.success("Feedback updated");
      onClose();
    },
    onError: (error) => toast.error(feedbackErrorMessage(error)),
  });

  const userName = feedback.profile?.full_name?.trim() || "SmartPark user";

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Review feedback"
      description="Update the status and send a response the user can see."
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="button" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? (
              <>
                <Loader2 className="animate-spin" aria-hidden /> Saving…
              </>
            ) : (
              "Save changes"
            )}
          </Button>
        </>
      }
    >
      <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-soft/60 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Category
            </p>
            <p className="mt-1 font-semibold text-navy">
              {FEEDBACK_CATEGORY_LABEL[feedback.category]}
            </p>
          </div>
          <div className="rounded-xl bg-soft/60 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Rating
            </p>
            <div className="mt-1 flex items-center gap-2">
              <RatingStars rating={feedback.rating} />
              <span className="text-xs text-muted-foreground">
                {FEEDBACK_RATING_LABEL[feedback.rating] ?? `${feedback.rating}/5`}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-navy">{userName}</p>
            <StatusBadge status={feedback.status} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Submitted {formatFeedbackDate(feedback.created_at)}
          </p>
          <p className="mt-2 break-words text-xs text-muted-foreground">
            {feedback.contact_email ? `Contact: ${feedback.contact_email}` : "No contact email"}
            {feedback.profile?.phone ? ` · ${feedback.profile.phone}` : ""}
          </p>
          <p className="mt-1 break-all text-[11px] text-muted-foreground/80">
            User ID: {feedback.user_id}
          </p>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Message
          </p>
          <p className="mt-2 whitespace-pre-line rounded-xl border bg-background p-3 text-sm">
            {feedback.message}
          </p>
          {feedback.attachment_path && (
            <div className="mt-3">
              <FeedbackAttachmentLink path={feedback.attachment_path} />
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="admin-feedback-status">Status</Label>
          <select
            id="admin-feedback-status"
            className={selectCls}
            value={status}
            onChange={(event) => setStatus(event.target.value as FeedbackStatus)}
          >
            {FEEDBACK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {FEEDBACK_STATUS_LABEL[value]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="admin-feedback-response">Response to user (optional)</Label>
            <span className="text-xs text-muted-foreground">
              {response.length}/{FEEDBACK_RESPONSE_MAX}
            </span>
          </div>
          <Textarea
            id="admin-feedback-response"
            rows={4}
            maxLength={FEEDBACK_RESPONSE_MAX}
            value={response}
            placeholder="Explain what changed or what the user can do next."
            onChange={(event) => setResponse(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Responses are visible to the submitting user in their feedback history.
          </p>
        </div>

        {mutation.isError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-danger-soft p-3 text-sm text-destructive"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {feedbackErrorMessage(mutation.error)}
          </div>
        )}
      </div>
    </Modal>
  );
}

function AdminFeedbackContent({ adminId }: { adminId: string }) {
  const [filters, setFilters] = useState<AdminFeedbackFilters>({});
  const [searchDraft, setSearchDraft] = useState("");
  const [selected, setSelected] = useState<AdminFeedbackRow | null>(null);

  const feedback = useQuery(adminFeedbackQuery(filters));
  const stats = useQuery(feedbackStatsQuery());

  const hasFilters = Object.values(filters).some(Boolean);

  const updateFilter = (patch: Partial<AdminFeedbackFilters>) =>
    setFilters((previous) => ({ ...previous, ...patch }));

  const applySearch = (event: FormEvent) => {
    event.preventDefault();
    updateFilter({ q: searchDraft.trim() || undefined });
  };

  const clearFilters = () => {
    setFilters({});
    setSearchDraft("");
  };

  const rows = feedback.data ?? [];
  const summary = stats.data;
  const average =
    summary?.averageRating !== null && summary?.averageRating !== undefined
      ? summary.averageRating.toFixed(1)
      : "—";

  return (
    <div className="container-page py-10">
      <PageHeader
        title="Feedback management"
        description="Review submissions, update their status and respond to users."
        action={
          <Button
            variant="outline"
            onClick={() => feedback.refetch()}
            disabled={feedback.isFetching}
          >
            {feedback.isFetching ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Refresh
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Inbox}
          label="Total feedback"
          value={summary ? summary.total : "—"}
          hint="All submissions"
        />
        <StatCard
          icon={Star}
          label="Average rating"
          value={average}
          hint={
            summary
              ? `${summary.total} rated submission${summary.total === 1 ? "" : "s"}`
              : "Out of 5"
          }
        />
        <StatCard
          icon={Clock3}
          label="Pending review"
          value={summary ? summary.byStatus.PENDING + summary.byStatus.UNDER_REVIEW : "—"}
          hint="Pending or under review"
        />
        <StatCard
          icon={CheckCircle2}
          label="Resolved"
          value={summary ? summary.byStatus.RESOLVED : "—"}
          hint="Closed as resolved"
        />
      </div>

      {summary && summary.total > 0 && (
        <div className="card-surface mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-xs text-muted-foreground">
          <span className="font-semibold text-navy">Rating breakdown:</span>
          {[5, 4, 3, 2, 1].map((rating) => (
            <span key={rating} className="inline-flex items-center gap-1">
              <Star className="size-3.5 fill-warning text-warning" aria-hidden />
              {rating} · {summary.byRating[rating] ?? 0}
            </span>
          ))}
          <span className="ml-auto">
            Categories:{" "}
            {FEEDBACK_CATEGORIES.filter((category) => summary.byCategory[category] > 0)
              .map(
                (category) =>
                  `${FEEDBACK_CATEGORY_LABEL[category]} ${summary.byCategory[category]}`,
              )
              .join(" · ") || "none"}
          </span>
        </div>
      )}

      <div className="card-surface mt-6 space-y-4 p-5">
        <form onSubmit={applySearch} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Label htmlFor="feedback-search" className="sr-only">
              Search feedback
            </Label>
            <Input
              id="feedback-search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search message or contact email…"
              className="pl-9"
            />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="filter-category">Category</Label>
            <select
              id="filter-category"
              className={selectCls}
              value={filters.category ?? ""}
              onChange={(event) =>
                updateFilter({
                  category: (event.target.value || undefined) as FeedbackCategory | undefined,
                })
              }
            >
              <option value="">All categories</option>
              {FEEDBACK_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {FEEDBACK_CATEGORY_LABEL[category]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="filter-status">Status</Label>
            <select
              id="filter-status"
              className={selectCls}
              value={filters.status ?? ""}
              onChange={(event) =>
                updateFilter({
                  status: (event.target.value || undefined) as FeedbackStatus | undefined,
                })
              }
            >
              <option value="">All statuses</option>
              {FEEDBACK_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {FEEDBACK_STATUS_LABEL[status]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="filter-rating">Rating</Label>
            <select
              id="filter-rating"
              className={selectCls}
              value={filters.rating?.toString() ?? ""}
              onChange={(event) =>
                updateFilter({
                  rating: event.target.value ? Number(event.target.value) : undefined,
                })
              }
            >
              <option value="">All ratings</option>
              {[5, 4, 3, 2, 1].map((rating) => (
                <option key={rating} value={rating}>
                  {rating} star{rating === 1 ? "" : "s"} · {FEEDBACK_RATING_LABEL[rating]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasFilters && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Active filters:</span>
            {filters.q && <FilterChip label={`“${filters.q}”`} />}
            {filters.category && <FilterChip label={FEEDBACK_CATEGORY_LABEL[filters.category]} />}
            {filters.status && <FilterChip label={FEEDBACK_STATUS_LABEL[filters.status]} />}
            {filters.rating && <FilterChip label={`${filters.rating} stars`} />}
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              <X aria-hidden /> Clear all
            </Button>
          </div>
        )}
      </div>

      <section className="mt-6" aria-live="polite">
        {feedback.isPending ? (
          <AdminFeedbackSkeleton />
        ) : feedback.isError ? (
          <EmptyState
            icon={AlertTriangle}
            title="Couldn't load feedback"
            description={feedbackErrorMessage(feedback.error)}
            action={<Button onClick={() => feedback.refetch()}>Try again</Button>}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={hasFilters ? Search : MessageSquare}
            title={hasFilters ? "No feedback matches these filters" : "No feedback yet"}
            description={
              hasFilters
                ? "Try a different search term, category, status or rating."
                : "When users submit feedback it will appear here for review."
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
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                Showing {rows.length} submission{rows.length === 1 ? "" : "s"}
                {rows.length >= FEEDBACK_ADMIN_LIMIT ? ` (latest ${FEEDBACK_ADMIN_LIMIT})` : ""}
              </p>
              {rows.length >= FEEDBACK_ADMIN_LIMIT && (
                <p className="text-xs text-muted-foreground">
                  Use filters to narrow older submissions.
                </p>
              )}
            </div>
            <ul className="grid gap-4 xl:grid-cols-2">
              {rows.map((item) => (
                <li key={item.id}>
                  <article className="card-surface flex h-full flex-col gap-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-soft px-2.5 py-1 text-xs font-semibold text-navy">
                          {FEEDBACK_CATEGORY_LABEL[item.category]}
                        </span>
                        <RatingStars rating={item.rating} />
                      </div>
                      <StatusBadge status={item.status} />
                    </div>

                    <p className="line-clamp-3 whitespace-pre-line text-sm text-foreground">
                      {item.message}
                    </p>

                    <div className="mt-auto space-y-1 border-t pt-3 text-xs text-muted-foreground">
                      <p className="font-medium text-foreground">
                        {item.profile?.full_name?.trim() || "SmartPark user"}
                        {item.contact_email ? ` · ${item.contact_email}` : ""}
                      </p>
                      <p>Submitted {formatFeedbackDate(item.created_at)}</p>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="self-start"
                      onClick={() => setSelected(item)}
                    >
                      Review &amp; respond
                    </Button>
                  </article>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {selected && (
        <ManageFeedbackModal
          key={selected.id}
          feedback={selected}
          adminId={adminId}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function FilterChip({ label }: { label: string }) {
  return (
    <span className="rounded-full bg-soft px-2.5 py-1 text-xs font-semibold text-navy">
      {label}
    </span>
  );
}

export function AdminFeedback() {
  return <AdminGuard>{(adminId) => <AdminFeedbackContent adminId={adminId} />}</AdminGuard>;
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, PageHeader } from "@/components/smartpark/States";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { FeedbackAttachmentLink } from "@/components/smartpark/FeedbackAttachmentLink";
import { UserGuard } from "@/components/smartpark/UserGuard";
import { useAuth } from "@/lib/auth";
import {
  ACCEPTED_FEEDBACK_ATTACHMENT_TYPES,
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_DESCRIPTION,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_MESSAGE_MIN,
  FEEDBACK_RATING_LABEL,
  createFeedback,
  feedbackErrorMessage,
  formatFeedbackDate,
  myFeedbackQuery,
  validateFeedbackForm,
  type FeedbackFieldErrors,
} from "@/lib/feedback";
import type { Feedback, FeedbackCategory } from "@/lib/types";
import { cn } from "@/lib/utils";

const selectCls =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function StarRating({
  value,
  onChange,
  error,
}: {
  value: number;
  onChange: (rating: number) => void;
  error?: string | undefined;
}) {
  return (
    <div>
      <div
        role="radiogroup"
        aria-label="Your rating"
        aria-describedby={error ? "rating-error" : undefined}
        className="flex flex-wrap items-center gap-2"
      >
        {[1, 2, 3, 4, 5].map((rating) => {
          const active = value >= rating;
          return (
            <button
              key={rating}
              type="button"
              role="radio"
              aria-checked={value === rating}
              aria-label={`${rating} ${rating === 1 ? "star" : "stars"} — ${FEEDBACK_RATING_LABEL[rating]}`}
              title={FEEDBACK_RATING_LABEL[rating]}
              onClick={() => onChange(rating)}
              className={cn(
                "grid size-11 place-items-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border-warning bg-warning-soft text-warning"
                  : "border-input bg-background text-muted-foreground hover:bg-soft",
              )}
            >
              <Star className={cn("size-5", active && "fill-warning")} aria-hidden />
            </button>
          );
        })}
        <span className="ml-1 text-sm text-muted-foreground" aria-live="polite">
          {value > 0 ? FEEDBACK_RATING_LABEL[value] : "Select a rating"}
        </span>
      </div>
      {error && (
        <p id="rating-error" className="mt-1.5 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function AttachmentPicker({
  file,
  error,
  onChange,
}: {
  file: File | null;
  error?: string | undefined;
  onChange: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const clear = () => {
    onChange(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div>
      <Label htmlFor="feedback-attachment">Screenshot (optional)</Label>
      <p className="mt-1 text-xs text-muted-foreground">
        Add a JPEG, PNG, WebP or AVIF image up to 5 MB. It stays private to you and our admins.
      </p>
      <input
        ref={inputRef}
        id="feedback-attachment"
        type="file"
        accept={ACCEPTED_FEEDBACK_ATTACHMENT_TYPES.join(",")}
        className="sr-only"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "attachment-error" : undefined}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
      {file ? (
        <div className="mt-3 flex items-center gap-3 rounded-xl border bg-soft/60 p-3">
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Selected screenshot preview"
              className="size-14 rounded-lg object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{file.name}</p>
            <p className="text-xs text-muted-foreground">
              {(file.size / 1024).toFixed(0)} KB · ready to upload
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remove screenshot"
            onClick={clear}
          >
            <X aria-hidden />
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="mt-3 w-full sm:w-auto"
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus aria-hidden /> Choose an image
        </Button>
      )}
      {error && (
        <p id="attachment-error" className="mt-1.5 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function FeedbackForm({ userId, defaultEmail }: { userId: string; defaultEmail: string }) {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<FeedbackCategory>("GENERAL");
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [contactEmail, setContactEmail] = useState(defaultEmail);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [errors, setErrors] = useState<FeedbackFieldErrors>({});
  const [submitted, setSubmitted] = useState(false);

  const mutation = useMutation({
    mutationFn: () =>
      createFeedback(userId, {
        category,
        rating,
        message,
        contactEmail: contactEmail.trim() || null,
        attachment,
      }),
    onSuccess: async () => {
      setSubmitted(true);
      setCategory("GENERAL");
      setRating(0);
      setMessage("");
      setContactEmail(defaultEmail);
      setAttachment(null);
      setErrors({});
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["my-feedback", userId] }),
        queryClient.invalidateQueries({ queryKey: ["feedback-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-feedback"] }),
      ]);
      toast.success("Thanks for your feedback!");
    },
    onError: (error) => {
      toast.error(feedbackErrorMessage(error));
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = validateFeedbackForm({
      category,
      rating,
      message,
      contactEmail,
      attachment,
    });
    setErrors(nextErrors);
    setSubmitted(false);
    if (Object.keys(nextErrors).length > 0) return;
    mutation.mutate();
  };

  const messageLength = message.trim().length;
  const messageOver = message.length > FEEDBACK_MESSAGE_MAX;

  return (
    <form onSubmit={submit} className="card-surface space-y-6 p-5 sm:p-6" noValidate>
      {submitted && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-success/30 bg-success-soft p-4 text-success"
        >
          <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Feedback received</p>
            <p className="text-sm">
              Thank you — our team will review it. You can track the status and any response in “My
              feedback”.
            </p>
          </div>
        </div>
      )}

      {mutation.isError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-danger-soft p-4 text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p className="text-sm">{feedbackErrorMessage(mutation.error)}</p>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="feedback-category">Category</Label>
          <select
            id="feedback-category"
            className={selectCls}
            value={category}
            aria-invalid={Boolean(errors.category)}
            aria-describedby={errors.category ? "category-error" : "category-help"}
            onChange={(event) => setCategory(event.target.value as FeedbackCategory)}
          >
            {FEEDBACK_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {FEEDBACK_CATEGORY_LABEL[value]}
              </option>
            ))}
          </select>
          <p id="category-help" className="text-xs text-muted-foreground">
            {FEEDBACK_CATEGORY_DESCRIPTION[category]}
          </p>
          {errors.category && (
            <p id="category-error" className="text-sm text-destructive">
              {errors.category}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="feedback-email">Contact email (optional)</Label>
          <Input
            id="feedback-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={contactEmail}
            aria-invalid={Boolean(errors.contactEmail)}
            aria-describedby={errors.contactEmail ? "email-error" : "email-help"}
            onChange={(event) => setContactEmail(event.target.value)}
          />
          <p id="email-help" className="text-xs text-muted-foreground">
            We'll use your account email unless you change it.
          </p>
          {errors.contactEmail && (
            <p id="email-error" className="text-sm text-destructive">
              {errors.contactEmail}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <Label>How would you rate SmartPark?</Label>
        <StarRating value={rating} onChange={setRating} error={errors.rating} />
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Label htmlFor="feedback-message">Your feedback</Label>
          <span
            className={cn(
              "text-xs",
              messageOver ? "font-semibold text-destructive" : "text-muted-foreground",
            )}
          >
            {message.length}/{FEEDBACK_MESSAGE_MAX}
          </span>
        </div>
        <Textarea
          id="feedback-message"
          rows={6}
          value={message}
          placeholder="What worked well? What could we improve? The more detail, the better."
          aria-invalid={Boolean(errors.message)}
          aria-describedby={errors.message ? "message-error" : "message-help"}
          onChange={(event) => setMessage(event.target.value)}
        />
        <p id="message-help" className="text-xs text-muted-foreground">
          {FEEDBACK_MESSAGE_MIN}–{FEEDBACK_MESSAGE_MAX} characters. Don't include passwords or
          payment card details.
        </p>
        {errors.message && (
          <p id="message-error" className="text-sm text-destructive">
            {errors.message}
          </p>
        )}
        {messageLength > 0 && messageLength < FEEDBACK_MESSAGE_MIN && !errors.message && (
          <p className="text-xs text-muted-foreground">
            {FEEDBACK_MESSAGE_MIN - messageLength} more character
            {FEEDBACK_MESSAGE_MIN - messageLength === 1 ? "" : "s"} needed.
          </p>
        )}
      </div>

      <AttachmentPicker file={attachment} error={errors.attachment} onChange={setAttachment} />

      <div className="flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Sparkles className="size-3.5" aria-hidden /> Your feedback is only visible to you and
          SmartPark admins.
        </p>
        <Button type="submit" size="lg" disabled={mutation.isPending}>
          {mutation.isPending ? (
            <>
              <Loader2 className="animate-spin" aria-hidden /> Sending…
            </>
          ) : (
            <>
              <Send aria-hidden /> Submit feedback
            </>
          )}
        </Button>
      </div>
    </form>
  );
}

function FeedbackHistory({ userId }: { userId: string }) {
  const feedback = useQuery(myFeedbackQuery(userId));

  if (feedback.isPending) {
    return (
      <div role="status" aria-label="Loading your feedback" className="space-y-4">
        {[0, 1, 2].map((index) => (
          <div key={index} className="card-surface space-y-3 p-5">
            <div className="flex justify-between gap-4">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-20" />
            </div>
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ))}
        <span className="sr-only">Loading your feedback…</span>
      </div>
    );
  }

  if (feedback.isError) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Couldn't load your feedback"
        description={feedbackErrorMessage(feedback.error)}
        action={<Button onClick={() => feedback.refetch()}>Try again</Button>}
      />
    );
  }

  const rows = feedback.data ?? [];

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Star}
        title="No feedback yet"
        description="Share your experience and we'll use it to make SmartPark better. You'll be able to follow its status here."
      />
    );
  }

  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">
        {rows.length} submission{rows.length === 1 ? "" : "s"} · newest first
      </p>
      <ul className="space-y-4">
        {rows.map((item) => (
          <li key={item.id}>
            <FeedbackHistoryCard feedback={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function FeedbackHistoryCard({ feedback }: { feedback: Feedback }) {
  const respondedAt = feedback.responded_at ?? null;
  return (
    <article className="card-surface space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-soft px-2.5 py-1 text-xs font-semibold text-navy">
            {FEEDBACK_CATEGORY_LABEL[feedback.category]}
          </span>
          <span
            className="inline-flex items-center gap-1 text-sm"
            aria-label={`${feedback.rating} out of 5 stars`}
          >
            {Array.from({ length: 5 }).map((_, index) => (
              <Star
                key={index}
                className={cn(
                  "size-4",
                  index < feedback.rating
                    ? "fill-warning text-warning"
                    : "text-muted-foreground/30",
                )}
                aria-hidden
              />
            ))}
            <span className="ml-1 text-xs text-muted-foreground">
              {FEEDBACK_RATING_LABEL[feedback.rating] ?? `${feedback.rating}/5`}
            </span>
          </span>
        </div>
        <StatusBadge status={feedback.status} />
      </div>

      <p className="whitespace-pre-line text-sm text-foreground">{feedback.message}</p>

      {feedback.attachment_path && <FeedbackAttachmentLink path={feedback.attachment_path} />}

      <p className="text-xs text-muted-foreground">
        Submitted {formatFeedbackDate(feedback.created_at)}
      </p>

      {feedback.admin_response ? (
        <div className="rounded-xl border bg-soft/60 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-navy">
            <MessageSquare className="size-4" aria-hidden /> Response from SmartPark
          </p>
          <p className="mt-2 whitespace-pre-line text-sm text-foreground">
            {feedback.admin_response}
          </p>
          {respondedAt && (
            <p className="mt-2 text-xs text-muted-foreground">{formatFeedbackDate(respondedAt)}</p>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {feedback.status === "PENDING"
            ? "We've received your feedback and it's waiting for review."
            : "Our team is looking into this. You'll see a response here when it's ready."}
        </p>
      )}
    </article>
  );
}

function FeedbackPageContent({ userId }: { userId: string }) {
  const { user } = useAuth();
  const defaultEmail = user?.email ?? "";
  const [tab, setTab] = useState<"submit" | "history">("submit");

  return (
    <div className="container-page py-10">
      <PageHeader
        title="Feedback"
        description="Tell us what's working, what isn't, and what you'd like to see next."
        action={
          <Button asChild variant="outline">
            <Link to="/bookings">Go to my bookings</Link>
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={(value) => setTab(value as "submit" | "history")}>
        <TabsList className="mb-6 flex h-auto w-full justify-start gap-1 p-1 sm:w-auto">
          <TabsTrigger value="submit" className="px-4 py-1.5">
            <Send className="mr-1.5 size-4" aria-hidden /> Give feedback
          </TabsTrigger>
          <TabsTrigger value="history" className="px-4 py-1.5">
            <MessageSquare className="mr-1.5 size-4" aria-hidden /> My feedback
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "submit" ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <FeedbackForm userId={userId} defaultEmail={defaultEmail} />
          <aside className="card-surface h-fit p-5 text-sm">
            <h2 className="font-display text-lg font-bold text-navy">How this works</h2>
            <ol className="mt-4 space-y-4 text-muted-foreground">
              <li className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-soft text-xs font-bold text-primary">
                  1
                </span>
                <span>Submit your feedback. Only you and our admins can read it.</span>
              </li>
              <li className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-soft text-xs font-bold text-primary">
                  2
                </span>
                <span>
                  We review it and set a status: pending, under review, resolved or rejected.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-soft text-xs font-bold text-primary">
                  3
                </span>
                <span>
                  Follow updates and any admin response under{" "}
                  <button
                    type="button"
                    className="font-semibold text-primary hover:underline"
                    onClick={() => setTab("history")}
                  >
                    My feedback
                  </button>
                  .
                </span>
              </li>
            </ol>
            <div className="mt-5 rounded-xl bg-soft/70 p-3 text-xs text-muted-foreground">
              For urgent payment or account issues, use the contact page so we can respond faster.
            </div>
          </aside>
        </div>
      ) : (
        <FeedbackHistory userId={userId} />
      )}
    </div>
  );
}

export function FeedbackPage() {
  return (
    <UserGuard
      redirectTo="/feedback"
      title="Log in to give feedback"
      description="Sign in to share feedback and follow its status in one place."
      actionLabel="Log in to continue"
    >
      {(userId) => <FeedbackPageContent userId={userId} />}
    </UserGuard>
  );
}

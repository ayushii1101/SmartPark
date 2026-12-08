import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Feedback, FeedbackCategory, FeedbackStatus, Profile } from "@/lib/types";

export const FEEDBACK_CATEGORIES: FeedbackCategory[] = [
  "GENERAL",
  "BUG",
  "UI_UX",
  "BOOKING",
  "PAYMENT",
  "OTHER",
];

export const FEEDBACK_STATUSES: FeedbackStatus[] = [
  "PENDING",
  "UNDER_REVIEW",
  "RESOLVED",
  "REJECTED",
];

export const FEEDBACK_CATEGORY_LABEL: Record<FeedbackCategory, string> = {
  GENERAL: "General",
  BUG: "Bug report",
  UI_UX: "UI / UX",
  BOOKING: "Booking",
  PAYMENT: "Payment",
  OTHER: "Other",
};

export const FEEDBACK_CATEGORY_DESCRIPTION: Record<FeedbackCategory, string> = {
  GENERAL: "Share an idea or tell us what you think.",
  BUG: "Something is broken or behaving unexpectedly.",
  UI_UX: "A screen is confusing, hard to use or hard to read.",
  BOOKING: "An issue with finding, creating or managing a booking.",
  PAYMENT: "A problem with a payment, receipt or refund.",
  OTHER: "Anything that doesn't fit the other categories.",
};

export const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = {
  PENDING: "Pending",
  UNDER_REVIEW: "Under review",
  RESOLVED: "Resolved",
  REJECTED: "Rejected",
};

export const FEEDBACK_RATING_LABEL: Record<number, string> = {
  1: "Very poor",
  2: "Poor",
  3: "Okay",
  4: "Good",
  5: "Excellent",
};

export const FEEDBACK_MESSAGE_MIN = 10;
export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_RESPONSE_MAX = 2000;
export const FEEDBACK_ADMIN_LIMIT = 200;

export const FEEDBACK_ATTACHMENT_BUCKET = "feedback-attachments";
export const FEEDBACK_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_FEEDBACK_ATTACHMENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

export type FeedbackFormValues = {
  category: FeedbackCategory;
  rating: number;
  message: string;
  contactEmail: string;
  attachment: File | null;
};

export type FeedbackFieldErrors = Partial<
  Record<"category" | "rating" | "message" | "contactEmail" | "attachment", string>
>;

export type FeedbackInput = {
  category: FeedbackCategory;
  rating: number;
  message: string;
  contactEmail: string | null;
  attachment: File | null;
};

export type AdminFeedbackFilters = {
  q?: string | undefined;
  category?: FeedbackCategory | undefined;
  status?: FeedbackStatus | undefined;
  rating?: number | undefined;
};

export type AdminFeedbackRow = Feedback & {
  profile: Pick<Profile, "id" | "full_name" | "phone"> | null;
};

export type FeedbackStats = {
  total: number;
  averageRating: number | null;
  byStatus: Record<FeedbackStatus, number>;
  byCategory: Record<FeedbackCategory, number>;
  byRating: Record<number, number>;
};

export class FeedbackError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "FeedbackError";
    this.code = code;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Strip characters that have meaning in PostgREST filter syntax. */
const clean = (value: string) =>
  value
    .replace(/[%,()*\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function isFeedbackCategory(value: unknown): value is FeedbackCategory {
  return typeof value === "string" && (FEEDBACK_CATEGORIES as readonly string[]).includes(value);
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return typeof value === "string" && (FEEDBACK_STATUSES as readonly string[]).includes(value);
}

export function validateFeedbackForm(values: FeedbackFormValues): FeedbackFieldErrors {
  const errors: FeedbackFieldErrors = {};

  if (!isFeedbackCategory(values.category)) {
    errors.category = "Choose a feedback category.";
  }

  if (!Number.isInteger(values.rating) || values.rating < 1 || values.rating > 5) {
    errors.rating = "Choose a rating from 1 to 5 stars.";
  }

  const message = values.message.trim();
  if (!message) {
    errors.message = "Tell us a little about your experience.";
  } else if (message.length < FEEDBACK_MESSAGE_MIN) {
    errors.message = `Add at least ${FEEDBACK_MESSAGE_MIN} characters so we can understand the issue.`;
  } else if (message.length > FEEDBACK_MESSAGE_MAX) {
    errors.message = `Keep your message to ${FEEDBACK_MESSAGE_MAX} characters or fewer.`;
  }

  const email = values.contactEmail.trim();
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) {
    errors.contactEmail = "Enter a valid email address, or leave this blank.";
  }

  if (values.attachment) {
    const problem = validateFeedbackAttachment(values.attachment);
    if (problem) errors.attachment = problem;
  }

  return errors;
}

/** Client-side guard mirroring what the private bucket should accept. */
export function validateFeedbackAttachment(file: File): string | null {
  if (!(ACCEPTED_FEEDBACK_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
    return "Choose a JPEG, PNG, WebP or AVIF image.";
  }
  if (file.size <= 0) return "That image file is empty.";
  if (file.size > FEEDBACK_ATTACHMENT_MAX_BYTES) return "Choose an image smaller than 5 MB.";
  return null;
}

export function feedbackErrorMessage(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const message = error instanceof Error ? error.message : "";

  if (code === "42501" || /row-level security|permission denied|not authorized/i.test(message)) {
    return "You don't have permission to do that.";
  }
  if (code === "23514" || /violates check constraint/i.test(message)) {
    return "Some details were rejected. Check the rating, message length and email and try again.";
  }
  if (code === "23503" || /violates foreign key constraint/i.test(message)) {
    return "Your account could not be linked to this feedback. Please log in again.";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (/bucket|storage|payload too large|mime/i.test(message)) {
    return "The screenshot could not be uploaded. Choose a smaller image and try again.";
  }
  if (code === "PGRST116" || /no rows|0 rows|JSON object requested/i.test(message)) {
    return "That feedback item wasn't found, or you don't have permission to manage it.";
  }
  if (message) return message;
  return "We couldn't save your feedback. Please try again.";
}

export async function uploadFeedbackAttachment(userId: string, file: File): Promise<string> {
  const problem = validateFeedbackAttachment(file);
  if (problem) throw new FeedbackError(problem, "VALIDATION");

  const extension =
    file.name
      .split(".")
      .pop()
      ?.toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from(FEEDBACK_ATTACHMENT_BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new FeedbackError(feedbackErrorMessage(error), error.name);
  return path;
}

export async function removeFeedbackAttachment(path: string): Promise<void> {
  const { error } = await supabase.storage.from(FEEDBACK_ATTACHMENT_BUCKET).remove([path]);
  if (error) throw new FeedbackError("The attachment could not be removed. Please try again.");
}

export async function feedbackAttachmentUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(FEEDBACK_ATTACHMENT_BUCKET)
    .createSignedUrl(path, 60 * 60 * 6);
  if (error || !data?.signedUrl) {
    throw new FeedbackError("That attachment is no longer available.");
  }
  return data.signedUrl;
}

export async function createFeedback(userId: string, input: FeedbackInput): Promise<Feedback> {
  const values: FeedbackFormValues = {
    category: input.category,
    rating: input.rating,
    message: input.message,
    contactEmail: input.contactEmail ?? "",
    attachment: input.attachment,
  };
  const errors = validateFeedbackForm(values);
  const firstError = Object.values(errors)[0];
  if (firstError) throw new FeedbackError(firstError, "VALIDATION");

  let attachmentPath: string | null = null;
  if (input.attachment) {
    attachmentPath = await uploadFeedbackAttachment(userId, input.attachment);
  }

  const { data, error } = await supabase
    .from("feedback")
    .insert({
      user_id: userId,
      category: input.category,
      rating: input.rating,
      message: input.message.trim(),
      contact_email: input.contactEmail?.trim() || null,
      attachment_path: attachmentPath,
    })
    .select("*")
    .single();

  if (error) {
    if (attachmentPath) {
      await removeFeedbackAttachment(attachmentPath).catch(() => undefined);
    }
    throw new FeedbackError(feedbackErrorMessage(error), error.code);
  }
  return data;
}

export async function updateFeedbackAdmin(
  id: string,
  input: { status: FeedbackStatus; adminResponse: string; respondedBy: string },
): Promise<Feedback> {
  if (!isFeedbackStatus(input.status)) {
    throw new FeedbackError("Choose a valid status.", "VALIDATION");
  }
  const response = input.adminResponse.trim();
  if (response.length > FEEDBACK_RESPONSE_MAX) {
    throw new FeedbackError(
      `Keep the response to ${FEEDBACK_RESPONSE_MAX} characters or fewer.`,
      "VALIDATION",
    );
  }

  const hasAdminActivity = Boolean(response) || input.status !== "PENDING";
  const { data, error } = await supabase
    .from("feedback")
    .update({
      status: input.status,
      admin_response: response || null,
      responded_by: hasAdminActivity ? input.respondedBy : null,
      responded_at: hasAdminActivity ? new Date().toISOString() : null,
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error) throw new FeedbackError(feedbackErrorMessage(error), error.code);
  return data;
}

export const myFeedbackQuery = (userId: string) =>
  queryOptions({
    queryKey: ["my-feedback", userId],
    enabled: Boolean(userId),
    queryFn: async (): Promise<Feedback[]> => {
      const { data, error } = await supabase
        .from("feedback")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw new FeedbackError(feedbackErrorMessage(error), error.code);
      return data ?? [];
    },
  });

export const adminFeedbackQuery = (filters: AdminFeedbackFilters) =>
  queryOptions({
    queryKey: ["admin-feedback", filters],
    queryFn: async (): Promise<AdminFeedbackRow[]> => {
      let query = supabase
        .from("feedback")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(FEEDBACK_ADMIN_LIMIT);

      if (filters.category) query = query.eq("category", filters.category);
      if (filters.status) query = query.eq("status", filters.status);
      if (filters.rating) query = query.eq("rating", filters.rating);

      const term = filters.q ? clean(filters.q) : "";
      if (term) query = query.or(`message.ilike.%${term}%,contact_email.ilike.%${term}%`);

      const { data, error } = await query;
      if (error) throw new FeedbackError(feedbackErrorMessage(error), error.code);

      const rows = data ?? [];
      if (!rows.length) return [];

      const userIds = [...new Set(rows.map((row) => row.user_id))];
      const { data: profiles, error: profileError } = await supabase
        .from("profiles")
        .select("id, full_name, phone")
        .in("id", userIds);
      if (profileError)
        throw new FeedbackError(feedbackErrorMessage(profileError), profileError.code);

      const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      return rows.map((row) => ({ ...row, profile: profileById.get(row.user_id) ?? null }));
    },
  });

export function feedbackStats(
  rows: Pick<Feedback, "rating" | "status" | "category">[],
): FeedbackStats {
  const byStatus: Record<FeedbackStatus, number> = {
    PENDING: 0,
    UNDER_REVIEW: 0,
    RESOLVED: 0,
    REJECTED: 0,
  };
  const byCategory: Record<FeedbackCategory, number> = {
    GENERAL: 0,
    BUG: 0,
    UI_UX: 0,
    BOOKING: 0,
    PAYMENT: 0,
    OTHER: 0,
  };
  const byRating: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratingTotal = 0;

  for (const row of rows) {
    byStatus[row.status] += 1;
    byCategory[row.category] += 1;
    byRating[row.rating] = (byRating[row.rating] ?? 0) + 1;
    ratingTotal += row.rating;
  }

  return {
    total: rows.length,
    averageRating: rows.length ? ratingTotal / rows.length : null,
    byStatus,
    byCategory,
    byRating,
  };
}

export const feedbackStatsQuery = () =>
  queryOptions({
    queryKey: ["feedback-stats"],
    queryFn: async (): Promise<FeedbackStats> => {
      const { data, error } = await supabase
        .from("feedback")
        .select("rating, status, category")
        .limit(5000);
      if (error) throw new FeedbackError(feedbackErrorMessage(error), error.code);
      return feedbackStats(data ?? []);
    },
  });

export function formatFeedbackDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

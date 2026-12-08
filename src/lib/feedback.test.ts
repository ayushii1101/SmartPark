import { describe, expect, it } from "vitest";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_RATING_LABEL,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABEL,
  feedbackErrorMessage,
  feedbackStats,
  formatFeedbackDate,
  validateFeedbackAttachment,
  validateFeedbackForm,
  type FeedbackStats,
} from "./feedback";

const validValues = {
  category: "GENERAL" as const,
  rating: 4,
  message: "This is a useful piece of feedback.",
  contactEmail: "user@example.com",
  attachment: null,
};

describe("feedback validation", () => {
  it("accepts a complete submission", () => {
    expect(validateFeedbackForm(validValues)).toEqual({});
  });

  it("requires a category, rating and message", () => {
    const errors = validateFeedbackForm({
      category: "NOPE" as never,
      rating: 0,
      message: "   ",
      contactEmail: "",
      attachment: null,
    });

    expect(errors.category).toMatch(/category/i);
    expect(errors.rating).toMatch(/1 to 5/);
    expect(errors.message).toMatch(/Tell us/);
  });

  it("enforces the message length limits", () => {
    expect(validateFeedbackForm({ ...validValues, message: "too short" }).message).toMatch(
      /at least 10/,
    );

    expect(validateFeedbackForm({ ...validValues, message: "x".repeat(2001) }).message).toMatch(
      /2000/,
    );
  });

  it("validates an optional contact email", () => {
    expect(
      validateFeedbackForm({ ...validValues, contactEmail: "not-an-email" }).contactEmail,
    ).toMatch(/valid email/);
    expect(validateFeedbackForm({ ...validValues, contactEmail: "" }).contactEmail).toBeUndefined();
  });

  it("validates attachment type and size", () => {
    const png = new File(["image"], "shot.png", { type: "image/png" });
    expect(validateFeedbackAttachment(png)).toBeNull();

    const svg = new File(["<svg/>"], "shot.svg", { type: "image/svg+xml" });
    expect(validateFeedbackAttachment(svg)).toMatch(/JPEG/);

    const empty = new File([], "empty.png", { type: "image/png" });
    expect(validateFeedbackAttachment(empty)).toMatch(/empty/);
  });
});

describe("feedback labels", () => {
  it("has a label for every category and status", () => {
    for (const category of FEEDBACK_CATEGORIES) {
      expect(FEEDBACK_CATEGORY_LABEL[category]).toBeTruthy();
    }
    for (const status of FEEDBACK_STATUSES) {
      expect(FEEDBACK_STATUS_LABEL[status]).toBeTruthy();
    }
    expect(Object.keys(FEEDBACK_RATING_LABEL)).toHaveLength(5);
  });
});

describe("feedback stats", () => {
  it("summarises totals, average rating and breakdowns", () => {
    const stats: FeedbackStats = feedbackStats([
      { rating: 5, status: "RESOLVED", category: "BUG" },
      { rating: 3, status: "PENDING", category: "BUG" },
      { rating: 1, status: "REJECTED", category: "PAYMENT" },
    ]);

    expect(stats.total).toBe(3);
    expect(stats.averageRating).toBe(3);
    expect(stats.byStatus).toEqual({
      PENDING: 1,
      UNDER_REVIEW: 0,
      RESOLVED: 1,
      REJECTED: 1,
    });
    expect(stats.byCategory.BUG).toBe(2);
    expect(stats.byCategory.PAYMENT).toBe(1);
    expect(stats.byRating[5]).toBe(1);
    expect(stats.byRating[1]).toBe(1);
  });

  it("returns a null average for an empty list", () => {
    expect(feedbackStats([]).averageRating).toBeNull();
  });
});

describe("feedback error messages", () => {
  it("maps permission and session errors to friendly copy", () => {
    expect(feedbackErrorMessage({ code: "42501", message: "denied" })).toMatch(/permission/);
    expect(feedbackErrorMessage(new Error("JWT expired"))).toMatch(/log in again/i);
    expect(feedbackErrorMessage({ code: "23514", message: "violates check constraint" })).toMatch(
      /rejected/i,
    );
  });

  it("returns the original message when it is informative", () => {
    expect(feedbackErrorMessage(new Error("Something specific went wrong"))).toBe(
      "Something specific went wrong",
    );
  });
});

describe("formatFeedbackDate", () => {
  it("formats valid dates and falls back for invalid values", () => {
    expect(formatFeedbackDate("2026-01-02T03:04:00.000Z")).toMatch(/2026/);
    expect(formatFeedbackDate("not-a-date")).toBe("not-a-date");
  });
});

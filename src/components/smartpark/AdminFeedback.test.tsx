import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminFeedbackRow, FeedbackStats } from "@/lib/feedback";
import type { AppRole } from "@/lib/types";

const updateFeedbackAdminMock = vi.hoisted(() => vi.fn());

const authState = vi.hoisted(() => ({
  user: { id: "admin-1", email: "admin@example.com" },
  loading: false,
  hasRole: ((role: AppRole) => role === "admin") as (role: AppRole) => boolean,
}));

const listState = vi.hoisted(() => ({
  current: {
    data: [] as AdminFeedbackRow[],
    isPending: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(),
  },
}));

const statsState = vi.hoisted(() => ({
  current: {
    data: undefined as FeedbackStats | undefined,
    isPending: false,
    isError: false,
    error: null as unknown,
  },
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}));

vi.mock("@/lib/feedback", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/feedback")>();
  return { ...actual, updateFeedbackAdmin: updateFeedbackAdminMock };
});

vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  useQuery: (options: { queryKey: unknown[] }) =>
    options.queryKey[0] === "feedback-stats" ? statsState.current : listState.current,
  useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
  useMutation: (options: { mutationFn: () => Promise<unknown> }) => ({
    mutate: () => {
      void options.mutationFn().catch(() => undefined);
    },
    isPending: false,
    isError: false,
    error: null,
  }),
}));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  search?: unknown;
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search: _search, children, ...rest }: LinkProps) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { AdminFeedback } from "./AdminFeedback";

function feedbackRow(overrides: Partial<AdminFeedbackRow> = {}): AdminFeedbackRow {
  return {
    id: "feedback-1",
    user_id: "user-1",
    category: "BUG",
    rating: 5,
    message: "The map sometimes overlaps the filter panel on small screens.",
    contact_email: "driver@example.com",
    attachment_path: null,
    status: "PENDING",
    admin_response: null,
    responded_by: null,
    responded_at: null,
    created_at: "2026-01-01T10:00:00.000Z",
    updated_at: "2026-01-01T10:00:00.000Z",
    profile: { id: "user-1", full_name: "Asha Rao", phone: "+91 90000 00000" },
    ...overrides,
  };
}

const stats: FeedbackStats = {
  total: 2,
  averageRating: 4,
  byStatus: { PENDING: 1, UNDER_REVIEW: 0, RESOLVED: 1, REJECTED: 0 },
  byCategory: { GENERAL: 0, BUG: 1, UI_UX: 1, BOOKING: 0, PAYMENT: 0, OTHER: 0 },
  byRating: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 },
};

beforeEach(() => {
  updateFeedbackAdminMock.mockReset();
  updateFeedbackAdminMock.mockResolvedValue(feedbackRow({ status: "RESOLVED" }));
  listState.current = {
    data: [feedbackRow()],
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
  };
  statsState.current = { data: stats, isPending: false, isError: false, error: null };
});

describe("AdminFeedback", () => {
  it("shows summary stats and the feedback queue", () => {
    render(<AdminFeedback />);

    expect(screen.getByRole("heading", { name: "Feedback management" })).toBeInTheDocument();
    expect(screen.getByText("Total feedback")).toBeInTheDocument();
    expect(screen.getByText("4.0")).toBeInTheDocument();
    expect(screen.getByText(/Asha Rao/)).toBeInTheDocument();
    expect(screen.getAllByText("Bug report").length).toBeGreaterThan(0);
    expect(
      screen.getByText("The map sometimes overlaps the filter panel on small screens."),
    ).toBeInTheDocument();
  });

  it("opens the review modal and saves an admin status and response", async () => {
    render(<AdminFeedback />);

    fireEvent.click(screen.getByRole("button", { name: /Review & respond/ }));
    expect(screen.getByText("Review feedback")).toBeInTheDocument();
    expect(screen.getByText(/User ID: user-1/)).toBeInTheDocument();

    fireEvent.change(
      screen.getByLabelText("Status", { selector: "select#admin-feedback-status" }),
      {
        target: { value: "RESOLVED" },
      },
    );
    fireEvent.change(screen.getByLabelText("Response to user (optional)"), {
      target: { value: "We fixed the mobile filter overlap." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateFeedbackAdminMock).toHaveBeenCalledTimes(1));
    expect(updateFeedbackAdminMock).toHaveBeenCalledWith("feedback-1", {
      status: "RESOLVED",
      adminResponse: "We fixed the mobile filter overlap.",
      respondedBy: "admin-1",
    });
  });

  it("shows an empty state when a filter matches nothing", () => {
    listState.current.data = [];
    render(<AdminFeedback />);

    expect(screen.getByText("No feedback yet")).toBeInTheDocument();
  });
});

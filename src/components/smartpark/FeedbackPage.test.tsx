import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Feedback } from "@/lib/types";

const createFeedbackMock = vi.hoisted(() => vi.fn());

const authState = vi.hoisted(() => ({
  user: { id: "user-1", email: "user@example.com" },
  loading: false,
}));

const historyState = vi.hoisted(() => ({
  current: {
    data: [] as Feedback[],
    isPending: false,
    isError: false,
    error: null as unknown,
    refetch: vi.fn(),
  },
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}));

vi.mock("@/lib/feedback", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/feedback")>();
  return { ...actual, createFeedback: createFeedbackMock };
});

vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  useQuery: () => historyState.current,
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

import { FeedbackPage } from "./FeedbackPage";

const feedback: Feedback = {
  id: "feedback-1",
  user_id: "user-1",
  category: "BOOKING",
  rating: 4,
  message: "The booking flow was clear and quick.",
  contact_email: "user@example.com",
  attachment_path: null,
  status: "RESOLVED",
  admin_response: "Thanks — glad it worked well.",
  responded_by: "admin-1",
  responded_at: "2026-01-02T10:00:00.000Z",
  created_at: "2026-01-01T10:00:00.000Z",
  updated_at: "2026-01-02T10:00:00.000Z",
};

beforeEach(() => {
  createFeedbackMock.mockReset();
  createFeedbackMock.mockResolvedValue(feedback);
  historyState.current = {
    data: [],
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  };
});

describe("FeedbackPage", () => {
  it("shows the feedback form for a signed-in user", () => {
    render(<FeedbackPage />);

    expect(screen.getByRole("heading", { name: "Feedback" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Give feedback/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /My feedback/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Category")).toBeInTheDocument();
    expect(screen.getByLabelText("Your feedback")).toBeInTheDocument();
    expect(screen.getByLabelText("Contact email (optional)")).toHaveValue("user@example.com");
  });

  it("shows field errors instead of submitting an empty form", async () => {
    render(<FeedbackPage />);

    fireEvent.click(screen.getByRole("button", { name: /Submit feedback/ }));

    expect(await screen.findByText("Choose a rating from 1 to 5 stars.")).toBeInTheDocument();
    expect(screen.getByText("Tell us a little about your experience.")).toBeInTheDocument();
    expect(createFeedbackMock).not.toHaveBeenCalled();
  });

  it("submits valid feedback for the signed-in user", async () => {
    render(<FeedbackPage />);

    fireEvent.click(screen.getByRole("radio", { name: /5 stars/ }));
    fireEvent.change(screen.getByLabelText("Your feedback"), {
      target: { value: "The new dashboard is much easier to scan." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit feedback/ }));

    await waitFor(() => expect(createFeedbackMock).toHaveBeenCalledTimes(1));
    expect(createFeedbackMock).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        category: "GENERAL",
        rating: 5,
        message: "The new dashboard is much easier to scan.",
        contactEmail: "user@example.com",
        attachment: null,
      }),
    );
  });

  it("shows submission status and the admin response in history", () => {
    historyState.current.data = [feedback];
    render(<FeedbackPage />);

    fireEvent.mouseDown(screen.getByRole("tab", { name: /My feedback/ }));

    expect(screen.getByText("The booking flow was clear and quick.")).toBeInTheDocument();
    expect(screen.getByText("Resolved")).toBeInTheDocument();
    expect(screen.getByText("Response from SmartPark")).toBeInTheDocument();
    expect(screen.getByText("Thanks — glad it worked well.")).toBeInTheDocument();
  });

  it("shows an empty state when the user has no feedback", () => {
    render(<FeedbackPage />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: /My feedback/ }));

    expect(screen.getByText("No feedback yet")).toBeInTheDocument();
  });
});

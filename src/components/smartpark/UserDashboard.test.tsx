import { render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserBooking } from "@/lib/bookings";

const authState = vi.hoisted(() => ({
  user: null as { id: string; email: string; user_metadata?: Record<string, unknown> } | null,
  profileName: null as string | null,
  loading: false,
}));

const bookingsState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQuery: () => bookingsState.current,
  };
});

vi.mock("@/components/smartpark/BookingCard", () => ({
  BookingCard: ({ booking }: { booking: UserBooking }) => (
    <div data-testid="booking-card">{booking.id}</div>
  ),
}));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  search?: unknown;
  params?: { id: string };
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search: _search, params, children, ...rest }: LinkProps) => (
    <a href={to.replace("$id", params?.id ?? "")} {...rest}>
      {children}
    </a>
  ),
}));

import { UserDashboard } from "./UserDashboard";

const userId = "11111111-1111-4111-8111-111111111111";

function booking(overrides: Partial<UserBooking> = {}): UserBooking {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    user_id: userId,
    space_id: "33333333-3333-4333-8333-333333333333",
    start_time: new Date(Date.now() + 86_400_000).toISOString(),
    end_time: new Date(Date.now() + 90_000_000).toISOString(),
    total_price: 100,
    rent_amount_paise: 10000,
    platform_fee_paise: 1000,
    total_payable_paise: 11000,
    amount_paid_paise: 11000,
    paid_at: "2026-01-01T00:00:00Z",
    payment_expires_at: "2099-01-01T09:15:00Z",
    payment_status: "PAID" as const,
    razorpay_order_id: "order_test",
    razorpay_payment_id: "pay_test",
    updated_at: "2026-01-01T00:00:00Z",
    status: "CONFIRMED",
    created_at: new Date().toISOString(),
    vehicle_registration: "RJ14AB1234",
    qr_token_hash: null,
    qr_token_created_at: null,
    parking_status: "NOT_ENTERED",
    entry_verified_at: null,
    exit_verified_at: null,
    entry_verified_by: null,
    exit_verified_by: null,
    space: null,
    listing: null,
    refund: null,
    ...overrides,
  };
}

function success(data: UserBooking[]) {
  return {
    data,
    isPending: false,
    isError: false,
    isSuccess: true,
    error: null,
    refetch: vi.fn(),
  };
}

function pending() {
  return {
    data: undefined,
    isPending: true,
    isError: false,
    isSuccess: false,
    error: null,
    refetch: vi.fn(),
  };
}

function failure(message: string) {
  return {
    data: undefined,
    isPending: false,
    isError: true,
    isSuccess: false,
    error: new Error(message),
    refetch: vi.fn(),
  };
}

function signIn() {
  authState.user = { id: userId, email: "user@example.com" };
  authState.profileName = "Priya Sharma";
  authState.loading = false;
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.user = null;
  authState.profileName = null;
  authState.loading = false;
  bookingsState.current = pending();
});

describe("UserDashboard", () => {
  it("waits for the session before loading bookings", () => {
    authState.loading = true;
    render(<UserDashboard />);

    expect(screen.getByText("Checking your session…")).toBeInTheDocument();
  });

  it("shows a dashboard skeleton while bookings load", () => {
    signIn();
    render(<UserDashboard />);

    expect(screen.getByRole("status", { name: "Loading your dashboard" })).toBeInTheDocument();
  });

  it("asks signed-out visitors to log in", () => {
    render(<UserDashboard />);

    expect(screen.getByText("Log in to view your bookings")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in to continue" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("greets the profile name and counts only this user's booking categories", () => {
    signIn();
    const activeStart = new Date(Date.now() - 3_600_000).toISOString();
    const activeEnd = new Date(Date.now() + 3_600_000).toISOString();
    const pastStart = new Date(Date.now() - 7_200_000).toISOString();
    const pastEnd = new Date(Date.now() - 3_600_000).toISOString();

    bookingsState.current = success([
      booking({ id: "upcoming-1" }),
      booking({ id: "upcoming-2" }),
      booking({ id: "active", start_time: activeStart, end_time: activeEnd }),
      booking({ id: "completed", status: "COMPLETED", start_time: pastStart, end_time: pastEnd }),
      booking({ id: "cancelled", status: "CANCELLED" }),
    ]);

    render(<UserDashboard />);

    expect(screen.getByRole("heading", { name: "Welcome back, Priya" })).toBeInTheDocument();

    const upcoming = screen.getByText("Upcoming bookings").closest(".card-surface");
    const active = screen.getByText("Active bookings").closest(".card-surface");
    const completed = screen.getByText("Completed bookings").closest(".card-surface");
    const cancelled = screen.getByText("Cancelled bookings").closest(".card-surface");

    expect(upcoming).toHaveTextContent("2");
    expect(active).toHaveTextContent("1");
    expect(completed).toHaveTextContent("1");
    expect(cancelled).toHaveTextContent("1");
    expect(screen.getAllByTestId("booking-card")).toHaveLength(4);
  });

  it("shows the most recent scheduled bookings first", () => {
    signIn();
    const base = Date.now();
    bookingsState.current = success([
      booking({ id: "oldest", start_time: new Date(base + 86_400_000).toISOString() }),
      booking({ id: "newest", start_time: new Date(base + 4 * 86_400_000).toISOString() }),
      booking({ id: "middle", start_time: new Date(base + 2 * 86_400_000).toISOString() }),
      booking({ id: "later", start_time: new Date(base + 3 * 86_400_000).toISOString() }),
      booking({ id: "soonest", start_time: new Date(base + 3_600_000).toISOString() }),
    ]);

    render(<UserDashboard />);

    expect(screen.getAllByTestId("booking-card").map((card) => card.textContent)).toEqual([
      "newest",
      "later",
      "middle",
      "oldest",
    ]);
  });

  it("offers Find parking when the user has no bookings", () => {
    signIn();
    bookingsState.current = success([]);

    render(<UserDashboard />);

    expect(screen.getByText("No bookings yet")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Find parking/ }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("link", { name: "View all bookings" })).toHaveAttribute(
      "href",
      "/bookings",
    );
  });

  it("shows a retry action when bookings fail to load", () => {
    signIn();
    bookingsState.current = failure("Network unavailable");

    render(<UserDashboard />);

    expect(screen.getByText("Couldn't load your dashboard")).toBeInTheDocument();
    expect(screen.getByText("Network unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

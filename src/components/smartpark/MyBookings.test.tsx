import { fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserBooking } from "@/lib/bookings";

const authState = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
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

import { MyBookings } from "./MyBookings";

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
  authState.loading = false;
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.user = null;
  authState.loading = false;
  bookingsState.current = pending();
});

describe("MyBookings", () => {
  it("shows a skeleton while bookings load", () => {
    signIn();
    render(<MyBookings />);

    expect(screen.getByRole("status", { name: "Loading your bookings" })).toBeInTheDocument();
  });

  it("renders the real status tabs with counts and filters the cards", () => {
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

    render(<MyBookings />);

    expect(screen.getByRole("tab", { name: /All/ })).toHaveTextContent("5");
    expect(screen.getByRole("tab", { name: /Upcoming/ })).toHaveTextContent("2");
    expect(screen.getByRole("tab", { name: /Active/ })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /Completed/ })).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /Cancelled/ })).toHaveTextContent("1");
    expect(screen.getAllByTestId("booking-card")).toHaveLength(5);

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Cancelled/ }));

    expect(screen.getAllByTestId("booking-card")).toHaveLength(1);
    expect(screen.getByTestId("booking-card")).toHaveTextContent("cancelled");
  });

  it("offers Find parking when there are no bookings at all", () => {
    signIn();
    bookingsState.current = success([]);

    render(<MyBookings />);

    expect(screen.getByText("No bookings yet")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Find parking/ }).length).toBeGreaterThanOrEqual(2);
  });

  it("shows an empty state for a filter and can return to all bookings", () => {
    signIn();
    bookingsState.current = success([booking({ id: "completed", status: "COMPLETED" })]);

    render(<MyBookings />);

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Upcoming/ }));

    expect(screen.getByText("No upcoming bookings")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "View all bookings" }));

    expect(screen.getByTestId("booking-card")).toHaveTextContent("completed");
  });

  it("shows a retry action when bookings fail to load", () => {
    signIn();
    bookingsState.current = failure("Network unavailable");

    render(<MyBookings />);

    expect(screen.getByText("Couldn't load your bookings")).toBeInTheDocument();
    expect(screen.getByText("Network unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

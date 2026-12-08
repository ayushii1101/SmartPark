import { fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserBooking } from "@/lib/bookings";

vi.mock("@/lib/payments", () => ({
  createPaymentOrderFn: vi.fn(),
  verifyPaymentFn: vi.fn(),
  getPaymentStatusFn: vi.fn(),
}));
import type { Listing, Space } from "@/lib/types";

vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  params?: { id: string };
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, params, children, ...rest }: LinkProps) => (
    <a href={to.replace("$id", params?.id ?? "")} {...rest}>
      {children}
    </a>
  ),
}));

import { BookingCard } from "./BookingCard";

const userId = "11111111-1111-4111-8111-111111111111";
const listingId = "22222222-2222-4222-8222-222222222222";
const spaceId = "33333333-3333-4333-8333-333333333333";

const listing: Listing = {
  id: listingId,
  owner_id: "99999999-9999-4999-8999-999999999999",
  title: "Marine Drive Parking",
  description: "Covered parking",
  address: "Marine Drive",
  city: "Mumbai",
  latitude: 19.076,
  longitude: 72.8777,
  vehicle_type: "CAR",
  price: 50,
  price_unit: "HOUR",
  capacity: 2,
  amenities: ["CCTV"],
  images: [],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

const space: Space = {
  id: spaceId,
  listing_id: listingId,
  space_number: "A1",
  status: "ACTIVE",
};

function booking(overrides: Partial<UserBooking> = {}): UserBooking {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    user_id: userId,
    space_id: spaceId,
    start_time: "2099-01-01T10:00:00Z",
    end_time: "2099-01-01T12:00:00Z",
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
    created_at: "2026-01-01T00:00:00Z",
    vehicle_registration: "RJ14AB1234",
    qr_token_hash: null,
    qr_token_created_at: null,
    parking_status: "NOT_ENTERED",
    entry_verified_at: null,
    exit_verified_at: null,
    entry_verified_by: null,
    exit_verified_by: null,
    space,
    listing,
    refund: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("BookingCard", () => {
  it("shows the real booking details and permitted actions", () => {
    render(<BookingCard booking={booking()} userId={userId} />);

    expect(screen.getByText("Marine Drive Parking")).toBeInTheDocument();
    expect(screen.getByText("Marine Drive, Mumbai")).toBeInTheDocument();
    expect(screen.getByText("Space A1")).toBeInTheDocument();
    expect(screen.getByText("Car")).toBeInTheDocument();
    expect(screen.getByText("Amount paid")).toBeInTheDocument();
    expect(screen.getAllByText(/₹\s?110/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View details" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View parking listing" })).toHaveAttribute(
      "href",
      `/parking/${listingId}`,
    );
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeInTheDocument();
  });

  it("does not offer cancellation once a booking has started or ended", () => {
    const { unmount } = render(
      <BookingCard booking={booking({ status: "COMPLETED" })} userId={userId} />,
    );
    expect(screen.queryByRole("button", { name: "Cancel booking" })).not.toBeInTheDocument();
    unmount();

    render(<BookingCard booking={booking({ status: "CANCELLED" })} userId={userId} />);
    expect(screen.queryByRole("button", { name: "Cancel booking" })).not.toBeInTheDocument();
  });

  it("opens booking details with the full reference", async () => {
    const row = booking();
    render(<BookingCard booking={row} userId={userId} />);

    fireEvent.click(screen.getByRole("button", { name: "View details" }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(row.id)).toBeInTheDocument();
  });

  it("handles a listing that is no longer publicly visible", () => {
    render(<BookingCard booking={booking({ listing: null })} userId={userId} />);

    expect(screen.getByText("Parking listing unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View parking listing" })).not.toBeInTheDocument();
  });

  it("shows the refund amount, percentage, reference and status for a booking", () => {
    render(
      <BookingCard
        booking={booking({
          status: "CANCELLED",
          refund: {
            id: "55555555-5555-4555-8555-555555555555",
            booking_id: "44444444-4444-4444-8444-444444444444",
            amount_paise: 5500,
            refund_percentage: 50,
            status: "PROCESSED",
            razorpay_refund_id: "rfnd_test_123",
            requested_at: "2026-01-02T10:00:00Z",
            processed_at: "2026-01-03T10:00:00Z",
            failed_at: null,
            failure_code: null,
            failure_reason: null,
            reconciliation_required: false,
            attempt_no: 1,
            created_at: "2026-01-02T10:00:00Z",
          },
        })}
        userId={userId}
      />,
    );

    expect(screen.getByText("Refund")).toBeInTheDocument();
    expect(screen.getByText(/₹\s?55 \(50%\)/)).toBeInTheDocument();
    expect(screen.getByText("rfnd_test_123")).toBeInTheDocument();
    expect(screen.getAllByText("Processed").length).toBeGreaterThanOrEqual(2);
  });

  it("shows pending and failed refund guidance to the customer", () => {
    const refund = {
      id: "55555555-5555-4555-8555-555555555555",
      booking_id: "44444444-4444-4444-8444-444444444444",
      amount_paise: 5500,
      refund_percentage: 50,
      status: "PENDING" as const,
      razorpay_refund_id: null,
      requested_at: "2026-01-02T10:00:00Z",
      processed_at: null,
      failed_at: null,
      failure_code: null,
      failure_reason: null,
      reconciliation_required: false,
      attempt_no: 1,
      created_at: "2026-01-02T10:00:00Z",
    };
    const { unmount } = render(
      <BookingCard booking={booking({ status: "CANCELLED", refund })} userId={userId} />,
    );
    expect(screen.getByText(/pending with Razorpay/i)).toBeInTheDocument();
    unmount();

    render(
      <BookingCard
        booking={booking({
          status: "CANCELLED",
          refund: {
            ...refund,
            status: "FAILED",
            failed_at: "2026-01-03T10:00:00Z",
            failure_code: "razorpay_refund_failed",
            failure_reason: "Bank declined",
          },
        })}
        userId={userId}
      />,
    );
    expect(screen.getByText(/support will reconcile/i)).toBeInTheDocument();
  });

  it("offers a 50% refund estimate when cancelling a paid booking after start", async () => {
    render(
      <BookingCard
        booking={booking({
          start_time: "2020-01-01T10:00:00Z",
          end_time: "2020-01-01T12:00:00Z",
        })}
        userId={userId}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));

    expect(await screen.findByText("Cancel and request a refund?")).toBeInTheDocument();
    expect(screen.getByText(/Refund estimate: 50% of the amount paid/)).toBeInTheDocument();
    expect(screen.getByText("Expected refund (50%)")).toBeInTheDocument();
    expect(screen.getByText(/session has started/i)).toBeInTheDocument();
  });

  it("never offers cancellation for a paid booking whose vehicle has exited", () => {
    render(
      <BookingCard
        booking={booking({ parking_status: "EXITED", entry_verified_at: "2026-01-01T10:00:00Z" })}
        userId={userId}
      />,
    );

    expect(screen.queryByRole("button", { name: "Cancel booking" })).not.toBeInTheDocument();
  });
});


import { fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OwnerParkingActivity } from "@/lib/ownerActivity";

const activityState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const statsState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const invalidateQueries = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQuery: (options: { queryKey: unknown[] }) =>
      options.queryKey[0] === "owner-activity-stats" ? statsState.current : activityState.current,
    useQueryClient: () => ({ invalidateQueries }),
  };
});

vi.mock("@/lib/realtime", () => ({ useBookingsRealtime: () => {} }));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: LinkProps) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { OwnerActivityContent } from "./OwnerActivity";

const ownerId = "11111111-1111-4111-8111-111111111111";

function row(overrides: Partial<OwnerParkingActivity> = {}): OwnerParkingActivity {
  return {
    booking_id: "33333333-3333-4333-8333-333333333333",
    booking_reference: "33333333",
    customer_name: "Asha Verma",
    vehicle_registration: "RJ14AB1234",
    listing_id: "44444444-4444-4444-8444-444444444444",
    listing_title: "Marine Drive Parking",
    listing_address: "Marine Drive",
    listing_city: "Mumbai",
    space_number: "A1",
    start_time: "2099-06-01T10:00:00Z",
    end_time: "2099-06-01T12:00:00Z",
    booking_status: "CONFIRMED",
    payment_status: "PAID",
    parking_status: "PARKED",
    entry_verified_at: "2099-06-01T09:55:00Z",
    exit_verified_at: null,
    entry_guard_name: "Ravi Guard",
    exit_guard_name: null,
    amount_paid_paise: null,
    refund_amount_paise: null,
    refund_percentage: null,
    refund_status: null,
    refund_requested_at: null,
    refund_processed_at: null,
    refund_reference: null,
    created_at: "2099-05-01T09:00:00Z",
    updated_at: "2099-06-01T09:55:00Z",
    ...overrides,
  };
}

function success(data: unknown) {
  return {
    data,
    isPending: false,
    isError: false,
    isSuccess: true,
    error: null,
    refetch: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  statsState.current = success({ today_entries: 5, currently_parked: 2, today_exits: 1 });
  activityState.current = success([
    row(),
    row({
      booking_id: "55555555-5555-4555-8555-555555555555",
      booking_reference: "55555555",
      customer_name: "Vikram Singh",
      vehicle_registration: null,
      parking_status: "NOT_ENTERED",
      entry_verified_at: null,
      entry_guard_name: null,
    }),
  ]);
});

describe("OwnerActivityContent", () => {
  it("shows owner parking statistics and activity details", () => {
    render(<OwnerActivityContent userId={ownerId} />);

    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("Asha Verma")).toBeInTheDocument();
    expect(screen.getByText("RJ14AB1234")).toBeInTheDocument();
    expect(screen.getByText("Guard: Ravi Guard")).toBeInTheDocument();
    expect(screen.getByText("Vehicle currently parked")).toBeInTheDocument();
    expect(screen.getByText("No entry yet")).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThan(0);
  });

  it("filters to currently parked vehicles", () => {
    render(<OwnerActivityContent userId={ownerId} />);

    fireEvent.click(screen.getByRole("button", { name: "Currently parked" }));

    expect(screen.getByText("Asha Verma")).toBeInTheDocument();
    expect(screen.queryByText("Vikram Singh")).not.toBeInTheDocument();
  });

  it("searches by customer, reference or guard", () => {
    render(<OwnerActivityContent userId={ownerId} />);

    fireEvent.change(screen.getByLabelText(/search parking activity/i), {
      target: { value: "vikram" },
    });

    expect(screen.getByText("Vikram Singh")).toBeInTheDocument();
    expect(screen.queryByText("Asha Verma")).not.toBeInTheDocument();
  });

  it("shows an empty state when there is no activity", () => {
    activityState.current = success([]);
    render(<OwnerActivityContent userId={ownerId} />);

    expect(screen.getByText("No parking activity yet")).toBeInTheDocument();
  });
});

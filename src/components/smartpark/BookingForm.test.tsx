import { act, fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking, Listing, Space } from "@/lib/types";

const createBookingMock = vi.hoisted(() => vi.fn());
const createPaymentOrderFnMock = vi.hoisted(() => vi.fn());
const verifyPaymentFnMock = vi.hoisted(() => vi.fn());
const getPaymentStatusFnMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/bookings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/bookings")>();
  return { ...actual, createBooking: createBookingMock };
});

vi.mock("@/lib/payments", () => ({
  createPaymentOrderFn: createPaymentOrderFnMock,
  verifyPaymentFn: verifyPaymentFnMock,
  getPaymentStatusFn: getPaymentStatusFnMock,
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

import { BookingForm } from "./BookingForm";

const userId = "11111111-1111-4111-8111-111111111111";

const listing: Listing = {
  id: "22222222-2222-4222-8222-222222222222",
  owner_id: "33333333-3333-4333-8333-333333333333",
  title: "Marine Drive Parking",
  description: "Covered parking",
  address: "Marine Drive",
  city: "Mumbai",
  latitude: null,
  longitude: null,
  vehicle_type: "CAR",
  price: 50,
  price_unit: "HOUR",
  capacity: 2,
  amenities: ["CCTV"],
  images: [],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

const spaceA1: Space = {
  id: "44444444-4444-4444-8444-444444444444",
  listing_id: listing.id,
  space_number: "A1",
  status: "ACTIVE",
};

const spaceA2: Space = {
  id: "55555555-5555-4555-8555-555555555555",
  listing_id: listing.id,
  space_number: "A2",
  status: "ACTIVE",
};

const spaces = [spaceA1, spaceA2];

const bookingRow: Booking = {
  id: "db-booking-1",
  user_id: userId,
  space_id: spaceA1.id,
  start_time: "2026-06-01T10:00:00.000Z",
  end_time: "2026-06-01T12:00:00.000Z",
  total_price: 100,
  status: "PENDING",
  created_at: "2026-06-01T09:00:00.000Z",
} as any;

function localInput(minutesFromNow: number): string {
  const date = new Date(Date.now() + minutesFromNow * 60_000);
  date.setSeconds(0, 0);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function renderForm(overrides: Partial<Parameters<typeof BookingForm>[0]> = {}) {
  return render(
    <BookingForm
      listing={listing}
      spaces={spaces}
      busySlots={[]}
      userId={userId}
      {...overrides}
    />,
  );
}

function chooseSpaceAndTimes(startMinutes = 120, endMinutes = 210) {
  fireEvent.click(screen.getByRole("radio", { name: /Space A1/ }));
  fireEvent.change(screen.getByLabelText("Start time"), { target: { value: localInput(startMinutes) } });
  fireEvent.change(screen.getByLabelText("End time"), { target: { value: localInput(endMinutes) } });
  fireEvent.change(screen.getByLabelText(/vehicle registration number/i), {
    target: { value: "RJ14AB1234" },
  });
}

function goToReview() {
  fireEvent.click(screen.getByRole("button", { name: /continue to review/i }));
}

beforeEach(() => {
  createBookingMock.mockReset();
  createPaymentOrderFnMock.mockReset();
  verifyPaymentFnMock.mockReset();
  getPaymentStatusFnMock.mockReset();
});

describe("BookingForm validation", () => {
  it("reports missing space and time values", () => {
    renderForm();

    goToReview();

    expect(screen.getByText("Choose a parking space.")).toBeInTheDocument();
    expect(screen.getByText("Choose a start time.")).toBeInTheDocument();
    expect(screen.getByText("Choose an end time.")).toBeInTheDocument();
    expect(screen.queryByText("Review your booking")).not.toBeInTheDocument();
    expect(createBookingMock).not.toHaveBeenCalled();
  });

  it("rejects a past start time", () => {
    renderForm();

    chooseSpaceAndTimes(-60, 60);
    goToReview();

    expect(screen.getByText("Start time must be in the future.")).toBeInTheDocument();
    expect(screen.queryByText("Review your booking")).not.toBeInTheDocument();
  });

  it("requires a vehicle registration number before review", () => {
    renderForm();

    fireEvent.click(screen.getByRole("radio", { name: /Space A1/ }));
    fireEvent.change(screen.getByLabelText("Start time"), {
      target: { value: localInput(120) },
    });
    fireEvent.change(screen.getByLabelText("End time"), {
      target: { value: localInput(210) },
    });
    goToReview();

    expect(screen.getByText("Enter your vehicle registration number.")).toBeInTheDocument();
    expect(screen.queryByText("Review your booking")).not.toBeInTheDocument();
  });

  it("rejects an end time before the start time", () => {
    renderForm();

    chooseSpaceAndTimes(120, 60);
    goToReview();

    expect(screen.getByText("End time must be after the start time.")).toBeInTheDocument();
    expect(screen.queryByText("Review your booking")).not.toBeInTheDocument();
  });

  it("shows the pricing estimate with fee before review", () => {
    renderForm();

    chooseSpaceAndTimes(120, 210);

    expect(screen.getByText("1 hr 30 min")).toBeInTheDocument();
    expect(screen.getAllByText(/₹100/).length).toBeGreaterThan(0);
    expect(screen.getByText(/SmartPark fee \(10%\)/i)).toBeInTheDocument();
  });
});

describe("BookingForm availability", () => {
  it("blocks review when the chosen space overlaps an existing booking", () => {
    const busyStart = new Date(Date.now() + 100 * 60_000).toISOString();
    const busyEnd = new Date(Date.now() + 200 * 60_000).toISOString();

    renderForm({
      busySlots: [{ space_id: spaceA1.id, start_time: busyStart, end_time: busyEnd }],
    });

    chooseSpaceAndTimes(120, 210);
    goToReview();

    expect(screen.getAllByText(/already booked for the selected time/i).length).toBeGreaterThan(0);
    expect(screen.queryByText("Review your booking")).not.toBeInTheDocument();
    expect(createBookingMock).not.toHaveBeenCalled();
  });

  it("warns when live availability could not be loaded", () => {
    renderForm({ availabilityUnavailable: true });

    expect(screen.getByText(/live availability couldn't be loaded/i)).toBeInTheDocument();
  });
});

describe("BookingForm submission", () => {
  it("shows a database error and allows a deliberate retry", async () => {
    createBookingMock.mockRejectedValue(
      new Error("This space is already booked for the selected time"),
    );

    renderForm();
    chooseSpaceAndTimes();
    goToReview();
    fireEvent.click(screen.getByRole("button", { name: /create booking & continue to payment/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/just booked/i);
    expect(screen.getByRole("button", { name: /create booking & continue to payment/i })).toBeEnabled();
    expect(createBookingMock).toHaveBeenCalledTimes(1);
  });

  it("submits only once while a booking request is in flight", async () => {
    let resolveBooking!: (booking: Booking) => void;
    const pending = new Promise<Booking>((resolve) => {
      resolveBooking = resolve;
    });
    createBookingMock.mockReturnValue(pending);

    renderForm();
    chooseSpaceAndTimes();
    goToReview();

    const confirm = screen.getByRole("button", { name: /create booking & continue to payment/i });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(createBookingMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Creating booking/i)).toBeInTheDocument();

    await act(async () => {
      resolveBooking(bookingRow);
    });

    expect(await screen.findByText("Booking created")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /pay now/i })).toBeInTheDocument();
  });

  it("renders created booking and payment state, not DB-unconfirmed confirmation", async () => {
    createBookingMock.mockResolvedValue(bookingRow);

    renderForm();
    chooseSpaceAndTimes();
    goToReview();
    fireEvent.click(screen.getByRole("button", { name: /create booking & continue to payment/i }));

    expect(await screen.findByText("Booking created")).toBeInTheDocument();
    expect(screen.getByText(/Complete payment to confirm this booking/i)).toBeInTheDocument();
    expect(screen.getByText("db-booking-1")).toBeInTheDocument();
    expect(screen.queryByText("This confirmation comes from the database.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /pay now/i })).toBeInTheDocument();
    expect(createBookingMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId, spaceId: spaceA1.id }),
    );
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking, Listing, Space } from "@/lib/types";

const supabaseMock = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));

import {
  BookingError,
  bookingCategory,
  bookingCounts,
  bookingErrorMessage,
  busySpaceIds,
  cancelBooking,
  cancelBookingErrorMessage,
  createBooking,
  filterBookings,
  recentBookings,
  userBookingsQuery,
  validateBookingForm,
} from "./bookings";

const d = (value: string) => new Date(value);

const userId = "11111111-1111-4111-8111-111111111111";
const spaceId = "22222222-2222-4222-8222-222222222222";

const bookingRow: Booking = {
  id: "33333333-3333-4333-8333-333333333333",
  user_id: userId,
  space_id: spaceId,
  start_time: "2026-06-01T10:00:00.000Z",
  end_time: "2026-06-01T12:00:00.000Z",
  total_price: 175,
  rent_amount_paise: 17500,
  platform_fee_paise: 1750,
  total_payable_paise: 19250,
  amount_paid_paise: 19250,
  paid_at: "2026-06-01T09:05:00.000Z",
  payment_expires_at: "2026-06-01T09:15:00.000Z",
  payment_status: "PAID",
  razorpay_order_id: "order_test",
  razorpay_payment_id: "pay_test",
  updated_at: "2026-06-01T09:05:00.000Z",
  status: "CONFIRMED",
  created_at: "2026-06-01T09:00:00.000Z",
  vehicle_registration: "RJ14AB1234",
  qr_token_hash: null,
  qr_token_created_at: null,
  parking_status: "NOT_ENTERED",
  entry_verified_at: null,
  exit_verified_at: null,
  entry_verified_by: null,
  exit_verified_by: null,
};

function mockInsert(result: {
  data: Booking | null;
  error: { message: string; code?: string } | null;
}) {
  const single = vi.fn().mockResolvedValue(result);
  const select = vi.fn(() => ({ single }));
  const insert = vi.fn(() => ({ select }));
  supabaseMock.from.mockReturnValue({ insert });
  return { insert, select, single };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("validateBookingForm", () => {
  const now = d("2026-06-01T09:00:00Z");

  it("reports missing space and times", () => {
    expect(
      validateBookingForm(
        { spaceId: "", start: null, end: null, vehicleRegistration: "RJ14AB1234" },
        now,
      ),
    ).toEqual({
      space: "Choose a parking space.",
      start: "Choose a start time.",
      end: "Choose an end time.",
    });
  });

  it("requires a vehicle registration number", () => {
    expect(
      validateBookingForm(
        {
          spaceId,
          start: d("2026-06-01T10:00:00Z"),
          end: d("2026-06-01T12:00:00Z"),
          vehicleRegistration: "   ",
        },
        now,
      ).vehicle,
    ).toBe("Enter your vehicle registration number.");
  });

  it("rejects an invalid vehicle registration number", () => {
    expect(
      validateBookingForm(
        {
          spaceId,
          start: d("2026-06-01T10:00:00Z"),
          end: d("2026-06-01T12:00:00Z"),
          vehicleRegistration: "AB12",
        },
        now,
      ).vehicle,
    ).toMatch(/valid vehicle registration/i);
  });

  it("rejects a start time in the past", () => {
    const errors = validateBookingForm(
      {
        spaceId,
        start: d("2026-06-01T08:59:00Z"),
        end: d("2026-06-01T10:00:00Z"),
        vehicleRegistration: "RJ14AB1234",
      },
      now,
    );

    expect(errors.start).toBe("Start time must be in the future.");
    expect(errors.end).toBeUndefined();
  });

  it("rejects a start time equal to the current time", () => {
    const errors = validateBookingForm(
      {
        spaceId,
        start: new Date(now),
        end: d("2026-06-01T10:00:00Z"),
        vehicleRegistration: "RJ14AB1234",
      },
      now,
    );

    expect(errors.start).toBe("Start time must be in the future.");
  });

  it("rejects an end time at or before the start time", () => {
    expect(
      validateBookingForm(
        {
          spaceId,
          start: d("2026-06-01T10:00:00Z"),
          end: d("2026-06-01T10:00:00Z"),
          vehicleRegistration: "RJ14AB1234",
        },
        now,
      ).end,
    ).toBe("End time must be after the start time.");

    expect(
      validateBookingForm(
        {
          spaceId,
          start: d("2026-06-01T10:00:00Z"),
          end: d("2026-06-01T09:30:00Z"),
          vehicleRegistration: "RJ14AB1234",
        },
        now,
      ).end,
    ).toBe("End time must be after the start time.");
  });

  it("accepts a valid future window", () => {
    expect(
      validateBookingForm(
        {
          spaceId,
          start: d("2026-06-01T10:00:00Z"),
          end: d("2026-06-01T12:00:00Z"),
          vehicleRegistration: "RJ14AB1234",
        },
        now,
      ),
    ).toEqual({});
  });
});

describe("busySpaceIds", () => {
  const start = d("2026-06-01T10:00:00Z");
  const end = d("2026-06-01T12:00:00Z");

  it("flags a space with an overlapping active booking", () => {
    expect(
      busySpaceIds(
        [
          {
            space_id: spaceId,
            start_time: "2026-06-01T11:00:00Z",
            end_time: "2026-06-01T13:00:00Z",
          },
        ],
        start,
        end,
      ),
    ).toEqual(new Set([spaceId]));
  });

  it("allows a back-to-back booking", () => {
    expect(
      busySpaceIds(
        [
          {
            space_id: spaceId,
            start_time: "2026-06-01T12:00:00Z",
            end_time: "2026-06-01T14:00:00Z",
          },
        ],
        start,
        end,
      ).size,
    ).toBe(0);
  });

  it("ignores malformed slots", () => {
    expect(
      busySpaceIds(
        [{ space_id: spaceId, start_time: "not-a-date", end_time: "also-bad" }],
        start,
        end,
      ).size,
    ).toBe(0);
  });
});

describe("createBooking", () => {
  it("submits only customer-controlled fields and returns the database row", async () => {
    const { insert, select } = mockInsert({ data: bookingRow, error: null });
    const start = d("2026-06-01T10:00:00Z");
    const end = d("2026-06-01T12:00:00Z");

    await expect(
      createBooking({ userId, spaceId, start, end, vehicleRegistration: "rj14 ab 1234" }),
    ).resolves.toBe(bookingRow);

    expect(supabaseMock.from).toHaveBeenCalledWith("bookings");
    expect(insert).toHaveBeenCalledWith({
      user_id: userId,
      space_id: spaceId,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      vehicle_registration: "RJ14AB1234",
    });
    expect(select).toHaveBeenCalledWith("*");
  });

  it("rejects an invalid registration before contacting the database", async () => {
    const { insert } = mockInsert({ data: bookingRow, error: null });

    await expect(
      createBooking({
        userId,
        spaceId,
        start: d("2026-06-01T10:00:00Z"),
        end: d("2026-06-01T12:00:00Z"),
        vehicleRegistration: "ABC",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(insert).not.toHaveBeenCalled();
  });

  it("surfaces a rejected database insert with its error code", async () => {
    mockInsert({
      data: null,
      error: { message: "This space is already booked for the selected time", code: "P0001" },
    });

    const attempt = createBooking({
      userId,
      spaceId,
      start: d("2026-06-01T10:00:00Z"),
      end: d("2026-06-01T12:00:00Z"),
      vehicleRegistration: "RJ14AB1234",
    });

    await expect(attempt).rejects.toBeInstanceOf(BookingError);
    await expect(attempt).rejects.toMatchObject({ code: "P0001" });
  });

  it("does not treat a missing returned row as confirmation", async () => {
    mockInsert({ data: null, error: null });

    await expect(
      createBooking({
        userId,
        spaceId,
        start: d("2026-06-01T10:00:00Z"),
        end: d("2026-06-01T12:00:00Z"),
        vehicleRegistration: "RJ14AB1234",
      }),
    ).rejects.toThrow("The database did not return a booking.");
  });
});

describe("bookingErrorMessage", () => {
  it("explains an availability conflict", () => {
    expect(
      bookingErrorMessage(new Error("This space is already booked for the selected time")),
    ).toMatch(/just booked/i);
  });

  it("explains an unavailable space", () => {
    expect(bookingErrorMessage(new Error("This parking space is not available"))).toMatch(
      /no longer available/i,
    );
  });

  it("explains an expired session", () => {
    expect(bookingErrorMessage(new Error("JWT expired"))).toMatch(/log in again/i);
  });

  it("falls back to the database message, then a generic message", () => {
    expect(bookingErrorMessage(new Error("Unexpected database failure"))).toBe(
      "Unexpected database failure",
    );
    expect(bookingErrorMessage(undefined)).toMatch(/couldn't complete/i);
  });
});

type Row = Record<string, unknown>;

function tableBuilder(rows: Row[]) {
  let current = rows;
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn((column: string, value: unknown) => {
      current = current.filter((row) => row[column] === value);
      return builder;
    }),
    in: vi.fn((column: string, values: unknown[]) => {
      current = current.filter((row) => values.includes(row[column]));
      return builder;
    }),
    order: vi.fn(() => builder),
    then: (
      resolve: (value: { data: Row[]; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve({ data: current, error: null }).then(resolve, reject),
  };
  return builder;
}

describe("booking categories", () => {
  const now = d("2026-06-01T11:00:00Z");

  it("derives upcoming, active, completed and cancelled from status and time", () => {
    expect(
      bookingCategory(
        {
          status: "CONFIRMED",
          start_time: "2026-06-01T12:00:00Z",
          end_time: "2026-06-01T14:00:00Z",
        },
        now,
      ),
    ).toBe("upcoming");
    expect(
      bookingCategory(
        { status: "PENDING", start_time: "2026-06-01T10:00:00Z", end_time: "2026-06-01T12:00:00Z" },
        now,
      ),
    ).toBe("active");
    expect(
      bookingCategory(
        {
          status: "COMPLETED",
          start_time: "2026-06-01T08:00:00Z",
          end_time: "2026-06-01T10:00:00Z",
        },
        now,
      ),
    ).toBe("completed");
    expect(
      bookingCategory(
        {
          status: "CONFIRMED",
          start_time: "2026-06-01T08:00:00Z",
          end_time: "2026-06-01T10:00:00Z",
        },
        now,
      ),
    ).toBe("completed");
    expect(
      bookingCategory(
        {
          status: "CANCELLED",
          start_time: "2026-06-01T12:00:00Z",
          end_time: "2026-06-01T14:00:00Z",
        },
        now,
      ),
    ).toBe("cancelled");
  });

  it("counts each category once", () => {
    const rows = [
      {
        status: "CONFIRMED" as const,
        start_time: "2026-06-01T12:00:00Z",
        end_time: "2026-06-01T14:00:00Z",
      },
      {
        status: "CONFIRMED" as const,
        start_time: "2026-06-01T10:00:00Z",
        end_time: "2026-06-01T12:00:00Z",
      },
      {
        status: "COMPLETED" as const,
        start_time: "2026-06-01T08:00:00Z",
        end_time: "2026-06-01T10:00:00Z",
      },
      {
        status: "CANCELLED" as const,
        start_time: "2026-06-02T08:00:00Z",
        end_time: "2026-06-02T10:00:00Z",
      },
    ];

    expect(bookingCounts(rows, now)).toEqual({
      upcoming: 1,
      active: 1,
      completed: 1,
      cancelled: 1,
    });
  });

  it("filters and orders recent bookings by their start time", () => {
    const rows = [
      {
        id: "a",
        status: "CONFIRMED" as const,
        start_time: "2026-06-03T10:00:00Z",
        end_time: "2026-06-03T12:00:00Z",
      },
      {
        id: "b",
        status: "CONFIRMED" as const,
        start_time: "2026-06-01T10:00:00Z",
        end_time: "2026-06-01T12:00:00Z",
      },
      {
        id: "c",
        status: "CANCELLED" as const,
        start_time: "2026-06-02T10:00:00Z",
        end_time: "2026-06-02T12:00:00Z",
      },
    ];

    expect(filterBookings(rows, "cancelled", now).map((row) => row.id)).toEqual(["c"]);
    expect(filterBookings(rows, "all", now)).toHaveLength(3);
    expect(recentBookings(rows, 2).map((row) => row.id)).toEqual(["a", "c"]);
  });
});

describe("userBookingsQuery", () => {
  const otherUserId = "99999999-9999-4999-8999-999999999999";
  const listingId = "55555555-5555-4555-8555-555555555555";

  const listingRow: Listing = {
    id: listingId,
    owner_id: otherUserId,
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

  const spaceRow: Space = {
    id: spaceId,
    listing_id: listingId,
    space_number: "A1",
    status: "ACTIVE",
  };

  it("filters by the signed-in user and resolves the space and listing", async () => {
    const otherBooking: Booking = {
      ...bookingRow,
      id: "99999999-9999-4999-8999-999999999999",
      user_id: otherUserId,
    };
    const tables: Record<string, Row[]> = {
      bookings: [bookingRow, otherBooking] as unknown as Row[],
      parking_spaces: [spaceRow] as unknown as Row[],
      parking_listings: [listingRow] as unknown as Row[],
    };
    const builders: Record<string, ReturnType<typeof tableBuilder>> = {};

    supabaseMock.from.mockImplementation((table: string) => {
      const builder = tableBuilder(tables[table] ?? []);
      builders[table] = builder;
      return builder;
    });

    const data = await userBookingsQuery(userId).queryFn!({} as never);

    expect(builders["bookings"]?.eq).toHaveBeenCalledWith("user_id", userId);
    expect(data).toHaveLength(1);
    expect(data[0]?.space?.space_number).toBe("A1");
    expect(data[0]?.listing?.title).toBe("Marine Drive Parking");
  });

  it("still returns bookings when the refund history cannot be read", async () => {
    const tables: Record<string, Row[]> = {
      bookings: [bookingRow] as unknown as Row[],
      parking_spaces: [spaceRow] as unknown as Row[],
      parking_listings: [listingRow] as unknown as Row[],
    };

    const refundsBuilder = {
      select: vi.fn(() => refundsBuilder),
      in: vi.fn(() => refundsBuilder),
      order: vi.fn(() => refundsBuilder),
      then: (
        resolve: (value: {
          data: null;
          error: { message: string; code: string };
        }) => unknown,
      ) =>
        Promise.resolve({
          data: null,
          error: {
            message: "Could not find the table 'public.booking_refunds' in the schema cache",
            code: "PGRST205",
          },
        }).then(resolve),
    };

    supabaseMock.from.mockImplementation((table: string) => {
      if (table === "booking_refunds") return refundsBuilder;
      return tableBuilder(tables[table] ?? []);
    });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      const data = await userBookingsQuery(userId).queryFn!({} as never);

      expect(data).toHaveLength(1);
      expect(data[0]?.refund).toBeNull();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("cancelBooking", () => {
  it("cancels only the signed-in user's booking", async () => {
    const single = vi.fn().mockResolvedValue({
      data: { ...bookingRow, status: "CANCELLED" },
      error: null,
    });
    const select = vi.fn(() => ({ single }));
    const eqUser = vi.fn(() => ({ select }));
    const eqId = vi.fn(() => ({ eq: eqUser }));
    const update = vi.fn(() => ({ eq: eqId }));
    supabaseMock.from.mockReturnValue({ update });

    await expect(cancelBooking({ userId, bookingId: bookingRow.id })).resolves.toMatchObject({
      status: "CANCELLED",
    });

    expect(update).toHaveBeenCalledWith({ status: "CANCELLED" });
    expect(eqId).toHaveBeenCalledWith("id", bookingRow.id);
    expect(eqUser).toHaveBeenCalledWith("user_id", userId);
  });

  it("explains when the database rejects a late cancellation", async () => {
    expect(cancelBookingErrorMessage(new Error("This booking can no longer be cancelled"))).toMatch(
      /no longer be cancelled/i,
    );
    expect(cancelBookingErrorMessage(new Error("row-level security"))).toMatch(
      /your own bookings/i,
    );
  });
});

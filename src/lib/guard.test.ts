import { beforeEach, describe, expect, it, vi } from "vitest";

const supabaseMock = vi.hoisted(() => ({
  rpc: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));

import {
  activateGuardInvite,
  guardActivationErrorMessage,
  guardActivityQuery,
  guardBookingReference,
  guardErrorMessage,
  guardStatsQuery,
  inspectBookingQr,
  verifyBookingQr,
  type GuardScanResult,
} from "./guard";

const token = "smartpark:booking:v1:33333333-3333-4333-8333-333333333333:abc123";

const scanRow: GuardScanResult = {
  booking_id: "33333333-3333-4333-8333-333333333333",
  booking_reference: "33333333",
  customer_name: "Asha Verma",
  vehicle_registration: "RJ14AB1234",
  listing_title: "Marine Drive Parking",
  listing_address: "Marine Drive",
  listing_city: "Mumbai",
  space_number: "A1",
  start_time: "2026-06-01T10:00:00Z",
  end_time: "2026-06-01T12:00:00Z",
  payment_status: "PAID",
  booking_status: "CONFIRMED",
  parking_status: "NOT_ENTERED",
  entry_verified_at: null,
  exit_verified_at: null,
  action: "ENTRY",
  message: "Ready to record entry.",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("inspectBookingQr", () => {
  it("trims the token, calls the RPC and returns the first row", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [scanRow], error: null });

    await expect(inspectBookingQr(`  ${token}  `)).resolves.toEqual(scanRow);
    expect(supabaseMock.rpc).toHaveBeenCalledWith("inspect_booking_qr", { _token: token });
  });

  it("rejects an empty token without contacting the database", async () => {
    await expect(inspectBookingQr("   ")).rejects.toThrow(/scan or paste/i);
    expect(supabaseMock.rpc).not.toHaveBeenCalled();
  });

  it("maps database errors to a friendly message", async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: null,
      error: { message: "This is not a valid SmartPark booking QR code" },
    });

    await expect(inspectBookingQr(token)).rejects.toThrow(/not a valid smartpark booking qr/i);
  });

  it("rejects when the database returns no row", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null });
    await expect(inspectBookingQr(token)).rejects.toThrow(/did not match any booking/i);
  });
});

describe("verifyBookingQr", () => {
  it("passes the requested action to the verification RPC", async () => {
    const parked = {
      ...scanRow,
      parking_status: "PARKED" as const,
      action: null,
      message: "Entry recorded successfully.",
    };
    supabaseMock.rpc.mockResolvedValue({ data: [parked], error: null });

    await expect(verifyBookingQr(token, "ENTRY")).resolves.toEqual(parked);
    expect(supabaseMock.rpc).toHaveBeenCalledWith("verify_booking_qr", {
      _token: token,
      _action: "ENTRY",
    });
  });

  it("surfaces a duplicate entry error", async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: null,
      error: { message: "Entry has already been recorded for this booking" },
    });

    await expect(verifyBookingQr(token, "ENTRY")).rejects.toThrow(/already been recorded/i);
  });
});

describe("activateGuardInvite", () => {
  it("returns the activated invitation", async () => {
    const activated = {
      invitation_id: "44444444-4444-4444-8444-444444444444",
      email: "guard@example.com",
      accepted_at: "2026-06-01T10:00:00Z",
    };
    supabaseMock.rpc.mockResolvedValue({ data: [activated], error: null });

    await expect(activateGuardInvite("  raw-token  ")).resolves.toEqual(activated);
    expect(supabaseMock.rpc).toHaveBeenCalledWith("activate_guard_invite", {
      _token: "raw-token",
    });
  });

  it("requires a token", async () => {
    await expect(activateGuardInvite("")).rejects.toThrow(/missing its token/i);
    expect(supabaseMock.rpc).not.toHaveBeenCalled();
  });

  it("maps an expired invitation", async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: null,
      error: { message: "This invitation has expired. Ask the owner to invite you again" },
    });

    await expect(activateGuardInvite("raw-token")).rejects.toThrow(/invitation has expired/i);
  });
});

describe("guardErrorMessage", () => {
  it.each([
    ["Guard access required", /guard access is required/i],
    ["This booking QR code is invalid or has been tampered with", /not a valid smartpark/i],
    ["Entry has already been recorded for this booking", /already been recorded/i],
    ["Exit has already been recorded for this booking", /exit has already been recorded/i],
    ["No entry has been recorded for this booking", /no entry has been recorded/i],
    ["Booking is not paid and confirmed", /not paid and confirmed/i],
    ["Entry is not open yet for this booking", /not open yet/i],
    ["This booking has expired and entry is no longer allowed", /expired/i],
    ["Booking not found", /no longer exists/i],
    ["Invalid guard action", /entry or exit/i],
    ["JWT expired", /session has expired/i],
  ])("maps %s", (message, expected) => {
    expect(guardErrorMessage(new Error(message))).toMatch(expected);
  });

  it("falls back for unknown and non-error values", () => {
    expect(guardErrorMessage(new Error("unexpected"))).toBe("unexpected");
    expect(guardErrorMessage(null)).toMatch(/couldn't verify this booking/i);
  });
});

describe("guardActivationErrorMessage", () => {
  it("explains email mismatches and expiry", () => {
    expect(
      guardActivationErrorMessage(
        new Error("This invitation was sent to a different email address"),
      ),
    ).toMatch(/different email address/i);
    expect(guardActivationErrorMessage(new Error("This invitation has expired"))).toMatch(
      /send a new one/i,
    );
    expect(guardActivationErrorMessage(new Error("This invitation link is invalid"))).toMatch(
      /invalid/i,
    );
  });
});

describe("guardBookingReference", () => {
  it("matches the database projection", () => {
    expect(guardBookingReference("33333333-3333-4333-8333-333333333333")).toBe("33333333");
  });
});

describe("guard query options", () => {
  it("returns zeroed stats when the RPC has no row", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null });
    const options = guardStatsQuery("user-1");
    const result = await options.queryFn!({} as never);
    expect(result).toEqual({ today_entries: 0, currently_parked: 0, today_exits: 0 });
    expect(supabaseMock.rpc).toHaveBeenCalledWith("guard_dashboard_stats");
  });

  it("requests a bounded activity limit", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null });
    const options = guardActivityQuery("user-1", 10);
    await options.queryFn!({} as never);
    expect(supabaseMock.rpc).toHaveBeenCalledWith("guard_activity_feed", { _limit: 10 });
  });
});

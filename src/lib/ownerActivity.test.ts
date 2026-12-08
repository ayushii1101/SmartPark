import { beforeEach, describe, expect, it, vi } from "vitest";

const supabaseMock = vi.hoisted(() => ({
  rpc: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));

import {
  normalizeGuardEmail,
  ownerActivityErrorMessage,
  ownerActivityQuery,
  ownerActivityStatsQuery,
  ownerGuardsQuery,
  revokeGuard,
  validateGuardEmail,
} from "./ownerActivity";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("normalizeGuardEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeGuardEmail("  Guard@Example.COM ")).toBe("guard@example.com");
  });
});

describe("validateGuardEmail", () => {
  it("requires an address", () => {
    expect(validateGuardEmail("   ")).toMatch(/enter the guard's email/i);
  });

  it("rejects malformed and overly long addresses", () => {
    expect(validateGuardEmail("not-an-email")).toMatch(/valid email/i);
    expect(validateGuardEmail(`guard@${"a".repeat(250)}.com`)).toMatch(/valid email/i);
  });

  it("accepts a valid address", () => {
    expect(validateGuardEmail("guard@example.com")).toBeNull();
  });
});

describe("revokeGuard", () => {
  it("calls the owner revocation RPC", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: null, error: null });
    await revokeGuard("invitation-1");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("owner_revoke_guard", {
      _invitation_id: "invitation-1",
    });
  });

  it("surfaces an ownership error", async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: null,
      error: { message: "Invitation not found" },
    });
    await expect(revokeGuard("invitation-1")).rejects.toThrow(/not found, or it does not belong/i);
  });
});

describe("ownerActivityErrorMessage", () => {
  it.each([
    ["Owner access required", /owner access is required/i],
    ["Invitation not found", /not found, or it does not belong/i],
    ["JWT expired", /session has expired/i],
    ["permission denied for table bookings", /do not have permission/i],
  ])("maps %s", (message, expected) => {
    expect(ownerActivityErrorMessage(new Error(message))).toMatch(expected);
  });

  it("falls through to the shared guard message mapping", () => {
    expect(ownerActivityErrorMessage(new Error("Guard access required"))).toMatch(
      /guard access is required/i,
    );
  });
});

describe("owner query options", () => {
  it("returns zeroed stats when the RPC has no row", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null });
    const result = await ownerActivityStatsQuery("owner-1").queryFn!({} as never);
    expect(result).toEqual({ today_entries: 0, currently_parked: 0, today_exits: 0 });
  });

  it("requests activity and guard lists", async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null });
    await ownerActivityQuery("owner-1", 25).queryFn!({} as never);
    await ownerGuardsQuery("owner-1").queryFn!({} as never);

    expect(supabaseMock.rpc).toHaveBeenCalledWith("owner_parking_activity", { _limit: 25 });
    expect(supabaseMock.rpc).toHaveBeenCalledWith("owner_list_guards");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Listing, Space } from "@/lib/types";

type QueryError = Error & { code?: string };
type QueryResult = { data: unknown; error: QueryError | null; count?: number | null };
type Call = { table: string; method: string; args: unknown[] };

const state = vi.hoisted(() => ({
  calls: [] as Call[],
  results: [] as QueryResult[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string, result: QueryResult) => {
    const record = (method: string, args: unknown[]) => state.calls.push({ table, method, args });
    const b: Record<string, unknown> = {
      select: (...args: unknown[]) => {
        record("select", args);
        return b;
      },
      eq: (...args: unknown[]) => {
        record("eq", args);
        return b;
      },
      in: (...args: unknown[]) => {
        record("in", args);
        return b;
      },
      gt: (...args: unknown[]) => {
        record("gt", args);
        return b;
      },
      order: (...args: unknown[]) => {
        record("order", args);
        return b;
      },
      insert: (...args: unknown[]) => {
        record("insert", args);
        return b;
      },
      update: (...args: unknown[]) => {
        record("update", args);
        return b;
      },
      delete: (...args: unknown[]) => {
        record("delete", args);
        return b;
      },
      single: () => {
        record("single", []);
        return Promise.resolve(result);
      },
      maybeSingle: () => {
        record("maybeSingle", []);
        return Promise.resolve(result);
      },
      then: (resolve: (value: QueryResult) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(result).then(resolve, reject),
    };
    return b;
  };

  return {
    supabase: {
      from: (table: string) => {
        state.calls.push({ table, method: "from", args: [table] });
        const result = state.results.shift() ?? { data: null, error: null, count: null };
        return builder(table, result);
      },
    },
  };
});

import {
  OwnerError,
  createListing,
  createSpace,
  deleteSpace,
  emptyListingFormValues,
  listingStatusActions,
  listingToFormValues,
  ownerErrorMessage,
  ownerListingQuery,
  ownerListingsQuery,
  ownerSpacesQuery,
  setListingStatus,
  setSpaceStatus,
  toListingInput,
  updateListing,
  validateListingForm,
  validateSpaceNumber,
  type ListingFormValues,
} from "./owner";

const ownerId = "11111111-1111-4111-8111-111111111111";
const listingId = "22222222-2222-4222-8222-222222222222";
const spaceId = "33333333-3333-4333-8333-333333333333";

const listing: Listing = {
  id: listingId,
  owner_id: ownerId,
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

const space: Space = {
  id: spaceId,
  listing_id: listingId,
  space_number: "A1",
  status: "ACTIVE",
};

function fail(message: string, code?: string): QueryError {
  const error = new Error(message) as QueryError;
  if (code) error.code = code;
  return error;
}

function validValues(overrides: Partial<ListingFormValues> = {}): ListingFormValues {
  return {
    ...emptyListingFormValues(),
    title: "Marine Drive Parking",
    description: "Covered parking",
    address: "Marine Drive",
    city: "Mumbai",
    price: "50",
    capacity: "2",
    ...overrides,
  };
}

function queue(...results: QueryResult[]) {
  state.results.push(...results);
}

function runQuery<T>(options: { queryFn?: unknown }): Promise<T> {
  const queryFn = options.queryFn as ((context: never) => T | Promise<T>) | undefined;
  if (!queryFn) throw new Error("Query is missing its query function");
  return Promise.resolve(queryFn({} as never));
}

beforeEach(() => {
  state.calls.length = 0;
  state.results.length = 0;
});

describe("validateListingForm", () => {
  it("requires the fields customers and maps need", () => {
    const errors = validateListingForm(emptyListingFormValues());

    expect(errors.title).toBeTruthy();
    expect(errors.address).toBeTruthy();
    expect(errors.city).toBeTruthy();
    expect(errors.price).toBeTruthy();
    expect(validateListingForm(validValues({ capacity: "" })).capacity).toBeTruthy();
    expect(errors.latitude).toBeUndefined();
    expect(errors.longitude).toBeUndefined();
  });

  it("rejects malformed prices and capacities", () => {
    expect(validateListingForm(validValues({ price: "-1" })).price).toBeTruthy();
    expect(validateListingForm(validValues({ price: "1.234" })).price).toBeTruthy();
    expect(validateListingForm(validValues({ price: "abc" })).price).toBeTruthy();
    expect(validateListingForm(validValues({ capacity: "0" })).capacity).toBeTruthy();
    expect(validateListingForm(validValues({ capacity: "1.5" })).capacity).toBeTruthy();
  });

  it("validates optional coordinates only when they are supplied", () => {
    expect(validateListingForm(validValues({ latitude: "", longitude: "" }))).toEqual({});
    expect(validateListingForm(validValues({ latitude: "91", longitude: "0" })).latitude).toBeTruthy();
    expect(validateListingForm(validValues({ latitude: "0", longitude: "-181" })).longitude).toBeTruthy();
    expect(validateListingForm(validValues({ latitude: "19.076", longitude: "72.8777" }))).toEqual({});
  });

  it("cannot reduce capacity below the spaces that already exist", () => {
    expect(validateListingForm(validValues({ capacity: "2" }), { existingSpaceCount: 3 }).capacity).toBe(
      "Capacity cannot be lower than the 3 spaces already created.",
    );
    expect(validateListingForm(validValues({ capacity: "3" }), { existingSpaceCount: 3 }).capacity).toBeUndefined();
  });
});

describe("listing form mapping", () => {
  it("normalizes values and drops amenities outside the supported list", () => {
    const input = toListingInput(
      validValues({
        title: "  Marine Drive  ",
        latitude: " 19.076 ",
        longitude: "",
        amenities: ["CCTV", "Not real"],
        images: ["owner/a.jpg"],
      }),
    );

    expect(input).toMatchObject({
      title: "Marine Drive",
      latitude: 19.076,
      longitude: null,
      price: 50,
      capacity: 2,
      amenities: ["CCTV"],
      images: ["owner/a.jpg"],
    });
  });

  it("loads null coordinates as empty optional fields", () => {
    expect(listingToFormValues(listing)).toMatchObject({
      latitude: "",
      longitude: "",
      price: "50",
      capacity: "2",
    });
  });
});

describe("createListing", () => {
  it("always inserts a published listing owned by the signed-in user", async () => {
    queue({ data: { ...listing, status: "APPROVED" }, error: null });

    const saved = await createListing(ownerId, validValues());

    expect(saved.status).toBe("APPROVED");
    expect(state.calls).toContainEqual({ table: "parking_listings", method: "from", args: ["parking_listings"] });
    expect(state.calls).toContainEqual({
      table: "parking_listings",
      method: "insert",
      args: [
        expect.objectContaining({
          owner_id: ownerId,
          status: "APPROVED",
          title: "Marine Drive Parking",
          latitude: null,
          longitude: null,
        }),
      ],
    });
  });

  it("surfaces ownership and validation failures from the database", async () => {
    queue({ data: null, error: fail("new row violates row-level security policy", "42501") });

    await expect(createListing(ownerId, validValues())).rejects.toMatchObject({
      name: "OwnerError",
      code: "42501",
      message: "You can only manage your own listings and spaces.",
    });
  });

  it("rejects invalid values before calling Supabase", async () => {
    await expect(createListing(ownerId, validValues({ price: "" }))).rejects.toMatchObject({
      code: "VALIDATION",
    });
    expect(state.calls).toEqual([]);
  });
});

describe("updateListing", () => {
  it("updates only editable fields and scopes the row to its owner", async () => {
    queue({ data: { ...listing, title: "Updated" }, error: null });

    await updateListing({
      ownerId,
      listingId,
      values: validValues({ title: "Updated" }),
      existingSpaceCount: 2,
    });

    const update = state.calls.find((call) => call.method === "update");
    expect(update).toBeTruthy();
    expect(update?.args[0]).not.toHaveProperty("status");
    expect(update?.args[0]).not.toHaveProperty("owner_id");
    expect(state.calls).toContainEqual({ table: "parking_listings", method: "eq", args: ["id", listingId] });
    expect(state.calls).toContainEqual({ table: "parking_listings", method: "eq", args: ["owner_id", ownerId] });
  });

  it("refuses to reduce capacity below existing spaces", async () => {
    await expect(
      updateListing({
        ownerId,
        listingId,
        values: validValues({ capacity: "1" }),
        existingSpaceCount: 2,
      }),
    ).rejects.toBeInstanceOf(OwnerError);
    expect(state.calls).toEqual([]);
  });
});

describe("setListingStatus", () => {
  it("allows owners to publish or deactivate only", async () => {
    await expect(
      setListingStatus({ ownerId, listingId, status: "REJECTED" as never }),
    ).rejects.toMatchObject({ code: "FORBIDDEN_STATUS" });
    expect(state.calls).toEqual([]);

    queue({ data: { ...listing, status: "APPROVED" }, error: null });
    await setListingStatus({ ownerId, listingId, status: "APPROVED" });
    expect(state.calls).toContainEqual({
      table: "parking_listings",
      method: "update",
      args: [{ status: "APPROVED" }],
    });
    expect(state.calls).toContainEqual({
      table: "parking_listings",
      method: "eq",
      args: ["owner_id", ownerId],
    });
  });

  it("maps legacy approval errors to a publish failure", () => {
    expect(ownerErrorMessage(fail("Only admins can approve or reject listings"))).toMatch(
      /couldn't be published/i,
    );
  });

  it("only offers publish and deactivate transitions", () => {
    expect(listingStatusActions("APPROVED")).toEqual([
      { status: "INACTIVE", label: "Deactivate listing" },
    ]);
    expect(listingStatusActions("INACTIVE")).toEqual([
      { status: "APPROVED", label: "Publish listing" },
    ]);
    expect(listingStatusActions("REJECTED")[0]?.status).toBe("APPROVED");
    expect(listingStatusActions("PENDING")[0]?.status).toBe("APPROVED");
  });
});

describe("owner queries", () => {
  it("lists only the signed-in owner's listings", async () => {
    queue({ data: [listing], error: null });

    await expect(runQuery(ownerListingsQuery(ownerId))).resolves.toEqual([listing]);
    expect(state.calls).toContainEqual({ table: "parking_listings", method: "eq", args: ["owner_id", ownerId] });
    expect(state.calls).toContainEqual({
      table: "parking_listings",
      method: "order",
      args: ["created_at", { ascending: false }],
    });
  });

  it("loads one listing with an owner filter and returns null for a bad id", async () => {
    await expect(runQuery(ownerListingQuery(ownerId, "not-a-uuid"))).resolves.toBeNull();
    expect(state.calls).toEqual([]);

    queue({ data: listing, error: null });
    await expect(runQuery(ownerListingQuery(ownerId, listingId))).resolves.toEqual(listing);
    expect(state.calls).toContainEqual({ table: "parking_listings", method: "eq", args: ["owner_id", ownerId] });
  });

  it("loads spaces for the owner's listing ids", async () => {
    queue({ data: [space], error: null });

    await expect(runQuery(ownerSpacesQuery([listingId]))).resolves.toEqual([space]);
    expect(state.calls).toContainEqual({ table: "parking_spaces", method: "in", args: ["listing_id", [listingId]] });
  });
});

describe("validateSpaceNumber", () => {
  it("rejects blank, long and duplicate numbers", () => {
    expect(validateSpaceNumber("", [])).toBeTruthy();
    expect(validateSpaceNumber("x".repeat(41), [])).toBeTruthy();
    expect(validateSpaceNumber("a1", ["A1"])).toMatch(/already exists/i);
    expect(validateSpaceNumber("B1", ["A1"])).toBeNull();
  });
});

describe("createSpace", () => {
  it("blocks new spaces when the listing capacity is reached", async () => {
    queue({ data: null, error: null, count: 2 });

    await expect(createSpace({ listingId, spaceNumber: "B1", capacity: 2 })).rejects.toMatchObject({
      code: "CAPACITY_REACHED",
    });
    expect(state.calls.some((call) => call.method === "insert")).toBe(false);
  });

  it("creates an ACTIVE space below capacity", async () => {
    queue({ data: null, error: null, count: 1 });
    queue({ data: { ...space, space_number: "B1" }, error: null });

    await expect(createSpace({ listingId, spaceNumber: " B1 ", capacity: 3 })).resolves.toMatchObject({
      space_number: "B1",
    });
    expect(state.calls).toContainEqual({
      table: "parking_spaces",
      method: "insert",
      args: [{ listing_id: listingId, space_number: "B1", status: "ACTIVE" }],
    });
  });

  it("reports duplicate numbers returned by the unique constraint", async () => {
    queue({ data: null, error: null, count: 0 });
    queue({ data: null, error: fail("duplicate key value violates unique constraint", "23505") });

    await expect(createSpace({ listingId, spaceNumber: "A1", capacity: 3 })).rejects.toMatchObject({
      code: "23505",
      message: "That space number is already used for this listing.",
    });
  });
});

describe("space safety guards", () => {
  it("blocks deactivation while upcoming bookings exist", async () => {
    queue({ data: null, error: null, count: 2 });

    await expect(setSpaceStatus({ spaceId, status: "INACTIVE" })).rejects.toMatchObject({
      code: "SPACE_HAS_FUTURE_BOOKINGS",
    });
    expect(state.calls.some((call) => call.method === "update")).toBe(false);
    expect(state.calls).toContainEqual({
      table: "bookings",
      method: "in",
      args: ["status", ["PENDING", "CONFIRMED"]],
    });
  });

  it("deactivates a space with no upcoming bookings", async () => {
    queue({ data: null, error: null, count: 0 });
    queue({ data: { ...space, status: "INACTIVE" }, error: null });

    await expect(setSpaceStatus({ spaceId, status: "INACTIVE" })).resolves.toMatchObject({ status: "INACTIVE" });
    expect(state.calls).toContainEqual({
      table: "parking_spaces",
      method: "update",
      args: [{ status: "INACTIVE" }],
    });
  });

  it("blocks deleting a space that has booking history", async () => {
    queue({ data: null, error: null, count: 1 });

    await expect(deleteSpace(spaceId)).rejects.toMatchObject({ code: "SPACE_HAS_BOOKINGS" });
    expect(state.calls.some((call) => call.method === "delete")).toBe(false);
  });

  it("deletes only a space with no booking records", async () => {
    queue({ data: null, error: null, count: 0 });
    queue({ data: { id: spaceId }, error: null });

    await expect(deleteSpace(spaceId)).resolves.toBeUndefined();
    expect(state.calls).toContainEqual({ table: "parking_spaces", method: "delete", args: [] });
    expect(state.calls).toContainEqual({ table: "parking_spaces", method: "eq", args: ["id", spaceId] });
  });
});

describe("ownerErrorMessage", () => {
  it("maps common database failures to owner-safe messages", () => {
    expect(ownerErrorMessage(fail("permission denied", "42501"))).toMatch(/only manage your own/i);
    expect(ownerErrorMessage(fail("duplicate key", "23505"))).toMatch(/space number/i);
    expect(ownerErrorMessage(fail("violates check constraint", "23514"))).toMatch(/price and capacity/i);
    expect(ownerErrorMessage(fail("JWT expired"))).toMatch(/log in again/i);
    expect(ownerErrorMessage(fail("Unexpected database failure"))).toBe("Unexpected database failure");
    expect(ownerErrorMessage(undefined)).toMatch(/couldn't save/i);
  });
});

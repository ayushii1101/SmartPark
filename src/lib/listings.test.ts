import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Listing } from "@/lib/types";

type QueryCall = { method: string; args: unknown[] };
type QueryError = { message: string; code?: string };
type QueryResult = {
  data: unknown;
  error: QueryError | null;
  count: number | null;
};
type QueryBuilder = {
  select: (...args: unknown[]) => QueryBuilder;
  eq: (...args: unknown[]) => QueryBuilder;
  or: (...args: unknown[]) => QueryBuilder;
  ilike: (...args: unknown[]) => QueryBuilder;
  gte: (...args: unknown[]) => QueryBuilder;
  lte: (...args: unknown[]) => QueryBuilder;
  in: (...args: unknown[]) => QueryBuilder;
  order: (...args: unknown[]) => QueryBuilder;
  range: (...args: unknown[]) => QueryBuilder;
  maybeSingle: () => Promise<QueryResult>;
  then: (
    resolve: (value: QueryResult) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise<unknown>;
};

const state = vi.hoisted(() => ({
  calls: [] as QueryCall[],
  data: null as unknown,
  error: null as QueryError | null,
  errorQueue: [] as (QueryError | null)[],
  count: null as number | null,
  rpcData: null as unknown,
  rpcError: null as QueryError | null,
}));

vi.mock("@/integrations/supabase/client", () => {
  const record = (method: string, args: unknown[]) => state.calls.push({ method, args });
  const result = (): QueryResult => ({
    data: state.data,
    error: state.errorQueue.length > 0 ? (state.errorQueue.shift() ?? null) : state.error,
    count: state.count,
  });
  const builder: QueryBuilder = {
    select: (...args) => {
      record("select", args);
      return builder;
    },
    eq: (...args) => {
      record("eq", args);
      return builder;
    },
    or: (...args) => {
      record("or", args);
      return builder;
    },
    ilike: (...args) => {
      record("ilike", args);
      return builder;
    },
    gte: (...args) => {
      record("gte", args);
      return builder;
    },
    lte: (...args) => {
      record("lte", args);
      return builder;
    },
    in: (...args) => {
      record("in", args);
      return builder;
    },
    order: (...args) => {
      record("order", args);
      return builder;
    },
    range: (...args) => {
      record("range", args);
      return builder;
    },
    maybeSingle: () => {
      record("maybeSingle", []);
      return Promise.resolve(result());
    },
    then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
  };

  return {
    supabase: {
      from: (table: string) => {
        record("from", [table]);
        return builder;
      },
      rpc: (fn: string, args?: unknown) => {
        record("rpc", args === undefined ? [fn] : [fn, args]);
        return Promise.resolve({ data: state.rpcData, error: state.rpcError });
      },
    },
  };
});

import { listingQuery, listingsQuery, ratingsQuery, type ListingFilters } from "./listings";

const runListings = async (filters: ListingFilters) => {
  const options = listingsQuery(filters);
  if (!options.queryFn) throw new Error("listingsQuery is missing its query function");
  return options.queryFn({} as never);
};

const runListing = async (id: string) => {
  const options = listingQuery(id);
  if (!options.queryFn) throw new Error("listingQuery is missing its query function");
  return options.queryFn({} as never);
};

const listing: Listing = {
  id: "11111111-1111-4111-8111-111111111111",
  owner_id: "22222222-2222-4222-8222-222222222222",
  title: "Marine Drive Parking",
  description: "Covered parking",
  address: "Marine Drive",
  city: "Mumbai",
  latitude: null,
  longitude: null,
  vehicle_type: "CAR",
  price: 50,
  price_unit: "HOUR",
  capacity: 10,
  amenities: ["CCTV"],
  images: ["owner/photo.jpg"],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  state.calls.length = 0;
  state.data = [];
  state.error = null;
  state.errorQueue.length = 0;
  state.count = 0;
  state.rpcData = [];
  state.rpcError = null;
});

describe("listingsQuery", () => {
  it("maps search filters to the existing PostgREST query and paginates", async () => {
    await runListings({
      q: " lot, (main) ",
      city: "Del hi",
      min: 100,
      max: 500,
      vehicle: "CAR",
      sort: "price_desc",
      page: 2,
    });

    expect(state.calls).toEqual([
      { method: "from", args: ["parking_listings"] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "eq", args: ["status", "APPROVED"] },
      {
        method: "or",
        args: ["title.ilike.%lot main%,address.ilike.%lot main%,city.ilike.%lot main%"],
      },
      { method: "ilike", args: ["city", "%Del hi%"] },
      { method: "gte", args: ["price", 100] },
      { method: "lte", args: ["price", 500] },
      { method: "in", args: ["vehicle_type", ["CAR", "ANY"]] },
      { method: "order", args: ["price", { ascending: false }] },
      { method: "range", args: [12, 23] },
    ]);
  });

  it("uses price ascending and the first page by default", async () => {
    state.data = [listing];
    state.count = 1;

    const result = await runListings({});

    expect(result).toEqual({ listings: [listing], total: 1 });
    expect(state.calls).toContainEqual({ method: "order", args: ["price", { ascending: true }] });
    expect(state.calls).toContainEqual({ method: "range", args: [0, 11] });
    expect(state.calls.some((c) => c.method === "or")).toBe(false);
    expect(state.calls.some((c) => c.method === "gte" || c.method === "lte")).toBe(false);
  });

  it("sorts newest listings by created_at", async () => {
    state.count = 0;

    await runListings({ sort: "newest", page: 3 });

    expect(state.calls).toContainEqual({
      method: "order",
      args: ["created_at", { ascending: false }],
    });
    expect(state.calls).toContainEqual({ method: "range", args: [24, 35] });
  });

  it("recovers the total when a page is beyond the last PostgREST row", async () => {
    state.count = 5;
    state.errorQueue = [{ message: "Requested range not satisfiable", code: "PGRST103" }, null];

    const result = await runListings({ page: 99 });

    expect(result).toEqual({ listings: [], total: 5 });
    expect(state.calls.filter((c) => c.method === "range")).toEqual([
      { method: "range", args: [1176, 1187] },
      { method: "range", args: [0, 11] },
    ]);
  });

  it("surfaces Supabase query errors", async () => {
    state.error = { message: "database unavailable" };

    await expect(runListings({})).rejects.toThrow("database unavailable");
  });
});

describe("listingQuery", () => {
  it("returns null for a non-UUID without querying Supabase", async () => {
    await expect(runListing("not-a-uuid")).resolves.toBeNull();
    expect(state.calls).toEqual([]);
  });

  it("returns null when an approved listing is not found", async () => {
    state.data = null;

    await expect(runListing(listing.id)).resolves.toBeNull();
    expect(state.calls).toContainEqual({ method: "from", args: ["parking_listings"] });
    expect(state.calls).toContainEqual({ method: "eq", args: ["id", listing.id] });
    expect(state.calls).toContainEqual({ method: "maybeSingle", args: [] });
  });
});

describe("ratingsQuery", () => {
  it("maps real aggregate ratings by listing id", async () => {
    state.rpcData = [
      { listing_id: listing.id, avg_rating: "4.5", review_count: 3 },
      { listing_id: "another", avg_rating: 5, review_count: 1 },
    ];
    const options = ratingsQuery();
    if (!options.queryFn) throw new Error("ratingsQuery is missing its query function");

    await expect(options.queryFn({} as never)).resolves.toEqual({
      [listing.id]: { avg: 4.5, count: 3 },
      another: { avg: 5, count: 1 },
    });
    expect(state.calls).toContainEqual({ method: "rpc", args: ["get_listing_ratings"] });
  });
});

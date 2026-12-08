import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Listing, VehicleType } from "@/lib/types";

export type ListingFilters = {
  q?: string | undefined;
  city?: string | undefined;
  min?: number | undefined;
  max?: number | undefined;
  vehicle?: VehicleType | undefined;
  sort?: "price_asc" | "price_desc" | "newest" | undefined;
  page?: number | undefined;
};

export const LISTINGS_PAGE_SIZE = 12;

export type ListingsResult = {
  listings: Listing[];
  total: number;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID_RE.test(v);

/** Strip characters that have meaning in PostgREST filter syntax. */
const clean = (v: string) => v.replace(/[%,()*\\]/g, " ").replace(/\s+/g, " ").trim();

export const listingsQuery = (f: ListingFilters) =>
  queryOptions({
    queryKey: ["listings", f],
    queryFn: async (): Promise<ListingsResult> => {
      const page = f.page && f.page > 1 ? Math.floor(f.page) : 1;
      const run = (pageNumber: number) => {
        const from = (pageNumber - 1) * LISTINGS_PAGE_SIZE;
        let q = supabase.from("parking_listings").select("*", { count: "exact" }).eq("status", "APPROVED");
        const term = f.q ? clean(f.q) : "";
        if (term) q = q.or(`title.ilike.%${term}%,address.ilike.%${term}%,city.ilike.%${term}%`);
        const city = f.city ? clean(f.city) : "";
        if (city) q = q.ilike("city", `%${city}%`);
        if (f.min !== undefined) q = q.gte("price", f.min);
        if (f.max !== undefined) q = q.lte("price", f.max);
        if (f.vehicle) q = q.in("vehicle_type", f.vehicle === "ANY" ? ["ANY"] : [f.vehicle, "ANY"]);
        q =
          f.sort === "price_desc"
            ? q.order("price", { ascending: false })
            : f.sort === "newest"
              ? q.order("created_at", { ascending: false })
              : q.order("price", { ascending: true });
        return q.range(from, from + LISTINGS_PAGE_SIZE - 1);
      };

      const { data, error, count } = await run(page);
      if (error?.code === "PGRST103" && page > 1) {
        // PostgREST rejects an offset beyond the last row. Fetch page one for the
        // real total so the UI can offer a way back instead of showing a query error.
        const first = await run(1);
        if (first.error) throw new Error(first.error.message);
        return { listings: [], total: first.count ?? 0 };
      }
      if (error) throw new Error(error.message);
      return { listings: data ?? [], total: count ?? data?.length ?? 0 };
    },
  });

export const listingQuery = (id: string) =>
  queryOptions({
    queryKey: ["listing", id],
    queryFn: async (): Promise<Listing | null> => {
      if (!isUuid(id)) return null;
      const { data, error } = await supabase
        .from("parking_listings")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });

export type Rating = { avg: number; count: number };

/** Real aggregated ratings from the database (no fabricated values). */
export const ratingsQuery = () =>
  queryOptions({
    queryKey: ["listing-ratings"],
    queryFn: async (): Promise<Record<string, Rating>> => {
      const { data, error } = await supabase.rpc("get_listing_ratings");
      if (error) throw new Error(error.message);
      const out: Record<string, Rating> = {};
      for (const r of data ?? []) out[r.listing_id] = { avg: Number(r.avg_rating), count: r.review_count };
      return out;
    },
    staleTime: 60_000,
  });

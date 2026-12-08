import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, SearchX, X } from "lucide-react";
import { SearchBar } from "@/components/smartpark/SearchBar";
import { ParkingCard } from "@/components/smartpark/ParkingCard";
import { SearchResultsMap } from "@/components/smartpark/SearchResultsMap";
import { SearchViewToggle, type SearchView } from "@/components/smartpark/SearchViewToggle";
import { EmptyState, PageHeader } from "@/components/smartpark/States";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  LISTINGS_PAGE_SIZE,
  listingsQuery,
  ratingsQuery,
  type ListingFilters,
} from "@/lib/listings";
import { VEHICLE_TYPES, vehicleLabel, type VehicleType } from "@/lib/types";

type Sort = NonNullable<ListingFilters["sort"]>;
const SORTS: { value: Sort; label: string }[] = [
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "newest", label: "Newest" },
];

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const pageNum = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isInteger(n) && n > 1 ? n : undefined;
};

type SearchParams = ListingFilters & { view?: SearchView | undefined };

export const Route = createFileRoute("/search")({
  validateSearch: (s: Record<string, unknown>): SearchParams => ({
    q: str(s["q"]),
    city: str(s["city"]),
    min: num(s["min"]),
    max: num(s["max"]),
    vehicle: VEHICLE_TYPES.includes(s["vehicle"] as VehicleType)
      ? (s["vehicle"] as VehicleType)
      : undefined,
    sort: SORTS.some((o) => o.value === s["sort"]) ? (s["sort"] as Sort) : undefined,
    page: pageNum(s["page"]),
    view: s["view"] === "map" ? "map" : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Find Parking — SmartPark" },
      {
        name: "description",
        content: "Search parking spaces by city, price and vehicle type on SmartPark.",
      },
      { property: "og:title", content: "Find Parking — SmartPark" },
      { property: "og:description", content: "Search parking spaces near you." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SearchPage,
});

const selectCls =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-soft py-1 pl-3 pr-1 text-xs font-semibold text-navy">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label} filter`}
        className="grid size-5 place-items-center rounded-full transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3" aria-hidden />
      </button>
    </span>
  );
}

function ResultsSkeleton() {
  return (
    <div role="status" aria-label="Loading parking spaces">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="card-surface overflow-hidden">
            <Skeleton className="aspect-[4/3] w-full rounded-none" />
            <div className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-5 w-12" />
              </div>
              <Skeleton className="h-4 w-3/4" />
              <div className="flex items-end justify-between border-t pt-4">
                <Skeleton className="h-6 w-24" />
                <Skeleton className="h-4 w-16" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">Finding parking…</span>
    </div>
  );
}

function SearchPage() {
  const search = Route.useSearch();
  const view: SearchView = search.view === "map" ? "map" : "list";
  const filters: ListingFilters = {
    q: search.q,
    city: search.city,
    min: search.min,
    max: search.max,
    vehicle: search.vehicle,
    sort: search.sort,
    page: search.page,
  };
  const navigate = useNavigate({ from: "/search" });
  const listings = useQuery(listingsQuery(filters));
  const ratings = useQuery(ratingsQuery());

  const [min, setMin] = useState(filters.min?.toString() ?? "");
  const [max, setMax] = useState(filters.max?.toString() ?? "");
  const page = filters.page ?? 1;
  useEffect(() => {
    setMin(filters.min?.toString() ?? "");
    setMax(filters.max?.toString() ?? "");
  }, [filters.min, filters.max]);

  const update = (patch: Partial<ListingFilters>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch, page: undefined }) });
  const goToPage = (next: number) =>
    navigate({ search: (prev) => ({ ...prev, page: next > 1 ? next : undefined }) });
  const changeView = (next: SearchView) =>
    navigate({ search: (prev) => ({ ...prev, view: next === "map" ? "map" : undefined }) });

  const applyPrice = (e: FormEvent) => {
    e.preventDefault();
    let lo = num(min);
    let hi = num(max);
    if (lo !== undefined && hi !== undefined && lo > hi) [lo, hi] = [hi, lo];
    update({ min: lo, max: hi });
  };

  const hasFilters =
    filters.q !== undefined ||
    filters.city !== undefined ||
    filters.min !== undefined ||
    filters.max !== undefined ||
    filters.vehicle !== undefined;
  const items = listings.data?.listings ?? [];
  const total = listings.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / LISTINGS_PAGE_SIZE));
  const firstResult = total === 0 ? 0 : (page - 1) * LISTINGS_PAGE_SIZE + 1;
  const lastResult = (page - 1) * LISTINGS_PAGE_SIZE + items.length;
  const priceLabel =
    filters.min !== undefined && filters.max !== undefined
      ? `₹${filters.min}–₹${filters.max}`
      : filters.min !== undefined
        ? `From ₹${filters.min}`
        : filters.max !== undefined
          ? `Up to ₹${filters.max}`
          : "";

  return (
    <div className="container-page py-10">
      <PageHeader title="Find parking" description="Browse parking spaces from local owners." />
      <SearchBar
        key={`${filters.q ?? ""}|${filters.city ?? ""}`}
        initialQuery={filters.q ?? ""}
        initialCity={filters.city ?? ""}
        onSearch={({ q, city }) => update({ q: q || undefined, city: city || undefined })}
      />

      <div className="mt-6 grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside
          className="card-surface h-fit space-y-5 p-5 lg:sticky lg:top-24"
          aria-label="Filters"
        >
          <div>
            <h2 className="font-display text-lg font-bold text-navy">Filters</h2>
            <p className="text-xs text-muted-foreground">Refine your search</p>
          </div>
          <form onSubmit={applyPrice} className="space-y-2">
            <span className="text-sm font-semibold">Price (₹)</span>
            <div className="flex gap-2">
              <div className="flex-1">
                <Label htmlFor="min" className="sr-only">
                  Minimum price
                </Label>
                <Input
                  id="min"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="Min"
                  value={min}
                  onChange={(e) => setMin(e.target.value)}
                />
              </div>
              <div className="flex-1">
                <Label htmlFor="max" className="sr-only">
                  Maximum price
                </Label>
                <Input
                  id="max"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="Max"
                  value={max}
                  onChange={(e) => setMax(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" variant="outline" size="sm" className="w-full">
              Apply price
            </Button>
          </form>
          <div className="space-y-2">
            <Label htmlFor="vehicle">Vehicle type</Label>
            <select
              id="vehicle"
              className={selectCls}
              value={filters.vehicle ?? ""}
              onChange={(e) =>
                update({ vehicle: (e.target.value || undefined) as VehicleType | undefined })
              }
            >
              <option value="">All vehicles</option>
              {VEHICLE_TYPES.filter((v) => v !== "ANY").map((v) => (
                <option key={v} value={v}>
                  {vehicleLabel[v]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="sort">Sort by</Label>
            <select
              id="sort"
              className={selectCls}
              value={filters.sort ?? "price_asc"}
              onChange={(e) => update({ sort: e.target.value as Sort })}
            >
              {SORTS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => navigate({ search: {} })}
            >
              Clear all filters
            </Button>
          )}
        </aside>

        <section aria-live="polite">
          {hasFilters && (
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Active filters
              </span>
              {filters.q && (
                <FilterChip label={`“${filters.q}”`} onRemove={() => update({ q: undefined })} />
              )}
              {filters.city && (
                <FilterChip
                  label={`City: ${filters.city}`}
                  onRemove={() => update({ city: undefined })}
                />
              )}
              {priceLabel && (
                <FilterChip
                  label={priceLabel}
                  onRemove={() => update({ min: undefined, max: undefined })}
                />
              )}
              {filters.vehicle && (
                <FilterChip
                  label={vehicleLabel[filters.vehicle]}
                  onRemove={() => update({ vehicle: undefined })}
                />
              )}
              <Button variant="ghost" size="sm" onClick={() => navigate({ search: {} })}>
                <X aria-hidden /> Clear all
              </Button>
            </div>
          )}
          {listings.isPending ? (
            <ResultsSkeleton />
          ) : listings.isError ? (
            <EmptyState
              icon={AlertTriangle}
              title="Couldn't load parking spaces"
              description={listings.error.message || "Please check your connection and try again."}
              action={<Button onClick={() => listings.refetch()}>Try again</Button>}
            />
          ) : items.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title={page > 1 && total > 0 ? "No results on this page" : "No parking spaces found"}
              description={
                page > 1 && total > 0
                  ? "There are results, but this page is out of range."
                  : hasFilters
                    ? "Try a different city or widen your price range."
                    : "No parking spaces are available yet."
              }
              action={
                page > 1 && total > 0 ? (
                  <Button variant="outline" onClick={() => goToPage(1)}>
                    Back to first page
                  </Button>
                ) : hasFilters ? (
                  <Button variant="outline" onClick={() => navigate({ search: {} })}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  Showing {firstResult}–{lastResult} of {total} {total === 1 ? "result" : "results"}
                </p>
                <SearchViewToggle value={view} onChange={changeView} />
              </div>
              {view === "map" ? (
                <SearchResultsMap listings={items} />
              ) : (
                <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                  {items.map((l) => {
                    const r = ratings.data?.[l.id];
                    return (
                      <ParkingCard
                        key={l.id}
                        listing={l}
                        rating={r?.avg ?? null}
                        reviewCount={r?.count ?? 0}
                      />
                    );
                  })}
                </div>
              )}
              {totalPages > 1 && (
                <nav
                  className="mt-8 flex items-center justify-between gap-4"
                  aria-label="Search results pages"
                >
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => goToPage(page - 1)}
                    disabled={page <= 1}
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    Page {Math.min(page, totalPages)} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => goToPage(page + 1)}
                    disabled={page >= totalPages}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

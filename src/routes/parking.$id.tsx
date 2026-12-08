import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, ArrowLeft, Car, Check, MapPin, SearchX, Star } from "lucide-react";
import { EmptyState, LoadingState } from "@/components/smartpark/States";
import { ParkingLocationMap } from "@/components/smartpark/ParkingLocationMap";
import { Button } from "@/components/ui/button";
import { listingQuery, ratingsQuery } from "@/lib/listings";
import { useImageUrls } from "@/lib/images";
import { formatINR } from "@/lib/booking";
import { unitLabel, vehicleLabel } from "@/lib/types";

export const Route = createFileRoute("/parking/$id")({
  head: () => ({
    meta: [
      { title: "Parking details — SmartPark" },
      { name: "description", content: "View parking space details, price and amenities on SmartPark." },
      { property: "og:title", content: "Parking details — SmartPark" },
      { property: "og:description", content: "View parking space details on SmartPark." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DetailsPage,
});

function Gallery({ paths, title }: { paths: string[]; title: string }) {
  const { data, isPending, isError, refetch, isFetching } = useImageUrls(paths);
  const [active, setActive] = useState(0);
  const urls = data ?? [];
  if (paths.length === 0) {
    return (
      <div className="grid aspect-[16/9] place-items-center rounded-2xl bg-soft text-primary/50">
        <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
          <Car className="size-12 text-primary/50" aria-hidden /> No photos provided
        </div>
      </div>
    );
  }
  if (isError && urls.length === 0) {
    return (
      <div className="grid aspect-[16/9] place-items-center rounded-2xl bg-soft">
        <div className="flex max-w-xs flex-col items-center gap-2 px-6 text-center text-sm text-muted-foreground">
          <AlertTriangle className="size-10 text-warning" aria-hidden />
          <p className="font-semibold text-foreground">Photos couldn't load</p>
          <p>This listing's photos are temporarily unavailable.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? "Retrying…" : "Retry"}
          </Button>
        </div>
      </div>
    );
  }
  if (isPending) return <div className="aspect-[16/9] animate-pulse rounded-2xl bg-soft" />;
  return (
    <div className="space-y-3">
      <img src={urls[active] ?? urls[0]} alt={title} className="aspect-[16/9] w-full rounded-2xl object-cover" />
      {urls.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {urls.map((u, i) => (
            <button
              key={u}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`Show photo ${i + 1}`}
              className={`shrink-0 overflow-hidden rounded-lg border-2 ${i === active ? "border-primary" : "border-transparent"}`}
            >
              <img src={u} alt="" className="h-16 w-24 object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DetailsPage() {
  const { id } = Route.useParams();
  const listing = useQuery(listingQuery(id));
  const ratings = useQuery(ratingsQuery());

  if (listing.isPending) return <LoadingState label="Loading parking details…" />;

  if (listing.isError) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={AlertTriangle}
          title="Couldn't load this parking space"
          description={listing.error.message || "Please try again."}
          action={<Button onClick={() => listing.refetch()}>Try again</Button>}
        />
      </div>
    );
  }

  const l = listing.data;
  if (!l) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={SearchX}
          title="Parking space not found"
          description="This listing doesn't exist, was removed, or is currently unavailable."
          action={<Button asChild><Link to="/search">Browse parking</Link></Button>}
        />
      </div>
    );
  }

  const r = ratings.data?.[l.id];
  const published = l.status === "APPROVED";

  return (
    <div className="container-page py-8">
      <Link to="/search" className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Back to search
      </Link>

      {!published && (
        <div role="note" className="mb-5 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          This listing is <strong>{l.status.toLowerCase()}</strong> and is hidden from customers.
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-8">
          <Gallery paths={l.images} title={l.title} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-soft px-3 py-1 text-xs font-semibold text-navy">{vehicleLabel[l.vehicle_type]}</span>
              <span className="flex items-center gap-1 text-sm font-semibold">
                <Star className="size-4 fill-warning text-warning" aria-hidden />
                {ratings.isPending ? (
                  <span className="font-normal text-muted-foreground">Loading reviews…</span>
                ) : ratings.isError ? (
                  <span className="font-normal text-muted-foreground">Reviews unavailable</span>
                ) : r && r.count > 0 ? (
                  <>
                    {r.avg.toFixed(1)} <span className="font-normal text-muted-foreground">({r.count} {r.count === 1 ? "review" : "reviews"})</span>
                  </>
                ) : (
                  <span className="font-normal text-muted-foreground">No reviews yet</span>
                )}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-extrabold text-navy sm:text-3xl">{l.title}</h1>
            <p className="mt-2 flex items-start gap-1.5 text-muted-foreground">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {l.address}, {l.city}
            </p>
          </div>

          <section>
            <h2 className="text-lg font-bold">About this space</h2>
            <p className="mt-2 whitespace-pre-line text-muted-foreground">{l.description || "The owner hasn't added a description."}</p>
          </section>

          <ParkingLocationMap listing={l} />

          <section>
            <h2 className="text-lg font-bold">Amenities</h2>
            {l.amenities.length ? (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {l.amenities.map((a) => (
                  <li key={a} className="flex items-center gap-2 text-sm">
                    <Check className="size-4 text-success" aria-hidden /> {a}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No amenities listed.</p>
            )}
          </section>
        </div>

        <aside className="card-surface h-fit p-6 lg:sticky lg:top-24">
          <div>
            <span className="font-display text-3xl font-extrabold text-navy">{formatINR(Number(l.price))}</span>
            <span className="text-muted-foreground"> / {unitLabel[l.price_unit]}</span>
          </div>
          <dl className="mt-5 space-y-2 border-t pt-5 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Vehicle</dt><dd className="font-semibold">{vehicleLabel[l.vehicle_type]}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Total spaces</dt><dd className="font-semibold">{l.capacity}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">City</dt><dd className="font-semibold">{l.city}</dd></div>
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">Availability is checked when you choose your dates.</p>
          {published ? (
            <Button asChild size="lg" className="mt-5 w-full">
              <Link to="/book/$id" params={{ id: l.id }}>Book this space</Link>
            </Button>
          ) : (
            <Button size="lg" className="mt-5 w-full" disabled>Not available for booking</Button>
          )}
        </aside>
      </div>
    </div>
  );
}

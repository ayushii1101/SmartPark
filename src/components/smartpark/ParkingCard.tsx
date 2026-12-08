import { Link } from "@tanstack/react-router";
import { Car, MapPin, Star } from "lucide-react";
import { useImageUrls } from "@/lib/images";
import { formatINR } from "@/lib/booking";
import { unitLabel, vehicleLabel, type Listing } from "@/lib/types";

export function ParkingImage({ paths, alt, className }: { paths: string[]; alt: string; className?: string }) {
  const { data, isError } = useImageUrls(paths.slice(0, 1));
  const src = data?.[0];
  if (src) return <img src={src} alt={alt} loading="lazy" className={className} />;
  const fallbackLabel = isError ? "Photo unavailable" : "No photo provided";
  return (
    <div
      role="img"
      aria-label={fallbackLabel}
      title={fallbackLabel}
      className={`grid place-items-center bg-soft text-primary/50 ${className ?? ""}`}
    >
      <Car className="size-10" aria-hidden />
    </div>
  );
}

export function ParkingCard({
  listing,
  rating,
  reviewCount,
  freeSpaces,
}: {
  listing: Listing;
  rating?: number | null;
  reviewCount?: number;
  freeSpaces?: number;
}) {
  return (
    <Link
      to="/parking/$id"
      params={{ id: listing.id }}
      className="card-surface card-hover group block overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        <ParkingImage
          paths={listing.images}
          alt={listing.title}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <span className="absolute left-3 top-3 rounded-full bg-background/95 px-3 py-1 text-xs font-semibold text-navy shadow-soft">
          {vehicleLabel[listing.vehicle_type]}
        </span>
      </div>
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="line-clamp-1 text-base font-bold">{listing.title}</h3>
          <span className="flex shrink-0 items-center gap-1 text-sm font-semibold">
            <Star className="size-4 fill-warning text-warning" aria-hidden />
            {rating ? rating.toFixed(1) : "New"}
            {reviewCount ? <span className="font-normal text-muted-foreground">({reviewCount})</span> : null}
          </span>
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          <span className="line-clamp-1">
            {listing.address}, {listing.city}
          </span>
        </p>
        <div className="mt-4 flex items-end justify-between border-t pt-4">
          <div>
            <span className="font-display text-xl font-extrabold text-navy">{formatINR(Number(listing.price))}</span>
            <span className="text-sm text-muted-foreground"> / {unitLabel[listing.price_unit]}</span>
          </div>
          {freeSpaces !== undefined ? (
            <span className={`text-xs font-semibold ${freeSpaces > 0 ? "text-success" : "text-destructive"}`}>
              {freeSpaces > 0 ? `${freeSpaces} of ${listing.capacity} free` : "Fully booked"}
            </span>
          ) : (
            <span className="text-xs font-semibold text-muted-foreground">
              {listing.capacity} {listing.capacity === 1 ? "space" : "spaces"}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

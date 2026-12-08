import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Car,
  CheckCircle2,
  EyeOff,
  Loader2,
  MapPin,
  Pencil,
  ParkingSquare,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState, PageHeader, StatCard } from "@/components/smartpark/States";
import { OwnerGuard } from "@/components/smartpark/OwnerGuard";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { formatINR } from "@/lib/booking";
import {
  LISTING_STATUS_LABEL,
  listingStatusActions,
  ownerErrorMessage,
  ownerListingsQuery,
  ownerSpacesQuery,
  setListingStatus,
} from "@/lib/owner";
import { unitLabel, type Listing } from "@/lib/types";

export function OwnerDashboard() {
  return (
    <OwnerGuard>
      {(userId) => (
        <div className="container-page py-10">
          <OwnerDashboardContent userId={userId} />
        </div>
      )}
    </OwnerGuard>
  );
}

export function OwnerDashboardContent({ userId }: { userId: string }) {
  const listings = useQuery(ownerListingsQuery(userId));
  const listingIds = (listings.data ?? []).map((listing) => listing.id);
  const spaces = useQuery(ownerSpacesQuery(listingIds));

  const spaceList = spaces.data ?? [];
  const counts = new Map<string, number>();
  for (const space of spaceList)
    counts.set(space.listing_id, (counts.get(space.listing_id) ?? 0) + 1);

  if (listings.isPending) return <LoadingState label="Loading your listings…" />;

  if (listings.isError) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Couldn't load your listings"
        description={listings.error.message || "Please try again."}
        action={<Button onClick={() => listings.refetch()}>Try again</Button>}
      />
    );
  }

  const rows = listings.data ?? [];

  if (rows.length === 0) {
    return (
      <>
        <PageHeader
          title="Owner dashboard"
          description="Create a listing, add parking spaces and manage availability."
          action={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to="/owner/activity">
                  <Activity aria-hidden /> Activity
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/owner/guards">
                  <ShieldCheck aria-hidden /> Guards
                </Link>
              </Button>
              <Button asChild>
                <Link to="/owner/listings/new">
                  <Plus aria-hidden /> Create listing
                </Link>
              </Button>
            </div>
          }
        />
        <EmptyState
          icon={ParkingSquare}
          title="No listings yet"
          description="Create your first parking listing. It becomes visible to customers as soon as you save it."
          action={
            <Button asChild>
              <Link to="/owner/listings/new">Create your first listing</Link>
            </Button>
          }
        />
      </>
    );
  }

  const published = rows.filter((listing) => listing.status === "APPROVED").length;
  const hidden = rows.length - published;

  return (
    <>
      <PageHeader
        title="Owner dashboard"
        description="Manage your listings and parking spaces."
        action={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/owner/activity">
                <Activity aria-hidden /> Activity
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/owner/guards">
                <ShieldCheck aria-hidden /> Guards
              </Link>
            </Button>
            <Button asChild>
              <Link to="/owner/listings/new">
                <Plus aria-hidden /> Create listing
              </Link>
            </Button>
          </div>
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Car} label="Listings" value={rows.length} />
        <StatCard icon={CheckCircle2} label="Published" value={published} />
        <StatCard icon={EyeOff} label="Hidden" value={hidden} />
        <StatCard
          icon={ParkingSquare}
          label="Parking spaces"
          value={spaces.isPending ? "…" : spaces.isError ? "—" : (spaces.data?.length ?? 0)}
          {...(spaces.isError ? { hint: "Spaces couldn't be loaded." } : {})}
        />
      </div>

      {spaces.isError && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
        >
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          <span className="flex-1">
            Parking spaces couldn't be loaded. Listing management is still available.
          </span>
          <Button size="sm" variant="outline" onClick={() => spaces.refetch()}>
            Retry
          </Button>
        </div>
      )}

      <ul className="grid gap-5 lg:grid-cols-2">
        {rows.map((listing) => (
          <li key={listing.id}>
            <OwnerListingCard
              listing={listing}
              userId={userId}
              spaceCount={counts.get(listing.id) ?? 0}
              spacesKnown={!spaces.isError && spaces.isSuccess}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function OwnerListingCard({
  listing,
  userId,
  spaceCount,
  spacesKnown,
}: {
  listing: Listing;
  userId: string;
  spaceCount: number;
  spacesKnown: boolean;
}) {
  return (
    <article className="card-surface flex h-full flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy">{listing.title}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span>
              {listing.address}, {listing.city}
            </span>
          </p>
        </div>
        <StatusBadge status={listing.status} label={LISTING_STATUS_LABEL[listing.status]} />
      </div>

      <dl className="grid grid-cols-2 gap-3 border-y py-3 text-sm">
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Price</dt>
          <dd className="font-semibold">
            {formatINR(Number(listing.price))}
            <span className="font-normal text-muted-foreground">
              {" "}
              / {unitLabel[listing.price_unit]}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Capacity</dt>
          <dd className="font-semibold">
            {spacesKnown ? `${spaceCount} of ${listing.capacity}` : listing.capacity} spaces
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Vehicle type</dt>
          <dd className="font-semibold">{listing.vehicle_type}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">Visibility</dt>
          <dd className="font-semibold">
            {listing.status === "APPROVED" ? "Visible to customers" : "Hidden from customers"}
          </dd>
        </div>
      </dl>

      {spacesKnown && spaceCount > listing.capacity && (
        <p className="flex gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3 py-2 text-xs">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
          <span>
            {spaceCount} spaces exist but capacity is {listing.capacity}. Update the listing
            capacity to match.
          </span>
        </p>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link to="/owner/listings/$id" params={{ id: listing.id }}>
            Manage spaces
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to="/owner/listings/$id" params={{ id: listing.id }}>
            <Pencil aria-hidden /> Edit listing
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to="/parking/$id" params={{ id: listing.id }}>
            View listing
          </Link>
        </Button>
      </div>

      <OwnerListingStatusActions listing={listing} userId={userId} />
    </article>
  );
}

function OwnerListingStatusActions({ listing, userId }: { listing: Listing; userId: string }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const actions = listingStatusActions(listing.status);

  if (actions.length === 0) return null;

  async function change(status: "APPROVED" | "INACTIVE") {
    setBusy(status);
    setError(null);
    try {
      await setListingStatus({ ownerId: userId, listingId: listing.id, status });
      await queryClient.invalidateQueries({ queryKey: ["owner-listings", userId] });
      await queryClient.invalidateQueries({ queryKey: ["owner-listing", userId, listing.id] });
    } catch (caught) {
      setError(ownerErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button
            key={action.status}
            type="button"
            size="sm"
            variant={action.status === "INACTIVE" ? "ghost" : "secondary"}
            disabled={busy !== null}
            onClick={() => void change(action.status)}
          >
            {busy === action.status ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {action.label}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

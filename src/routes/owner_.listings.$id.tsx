import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, SearchX } from "lucide-react";
import { ListingForm } from "@/components/smartpark/ListingForm";
import { OwnerGuard } from "@/components/smartpark/OwnerGuard";
import { SpaceManager } from "@/components/smartpark/SpaceManager";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { EmptyState, LoadingState, PageHeader } from "@/components/smartpark/States";
import { Button } from "@/components/ui/button";
import { isUuid } from "@/lib/listings";
import { LISTING_STATUS_LABEL, ownerListingQuery, listingSpacesQuery } from "@/lib/owner";
import type { Listing } from "@/lib/types";

export const Route = createFileRoute("/owner_/listings/$id")({
  head: () => ({
    meta: [
      { title: "Manage listing — SmartPark" },
      { name: "description", content: "Edit a SmartPark parking listing and manage its parking spaces." },
      { property: "og:title", content: "Manage listing — SmartPark" },
      { property: "og:description", content: "Edit your listing and manage parking spaces." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EditListingPage,
});

function EditListingPage() {
  const { id } = Route.useParams();

  return (
    <OwnerGuard>
      {(userId) => (
        <div className="container-page py-8">
          <Link
            to="/owner"
            className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden /> Back to owner dashboard
          </Link>
          <EditListingContent ownerId={userId} listingId={id} />
        </div>
      )}
    </OwnerGuard>
  );
}

function EditListingContent({ ownerId, listingId }: { ownerId: string; listingId: string }) {
  const listing = useQuery(ownerListingQuery(ownerId, listingId));

  if (!isUuid(listingId)) {
    return (
      <EmptyState
        icon={SearchX}
        title="Listing not found"
        description="This listing doesn't exist or you don't have permission to manage it."
        action={
          <Button asChild>
            <Link to="/owner">Back to owner dashboard</Link>
          </Button>
        }
      />
    );
  }

  if (listing.isPending) return <LoadingState label="Loading your listing…" />;

  if (listing.isError) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Couldn't load this listing"
        description={listing.error.message || "Please try again."}
        action={<Button onClick={() => listing.refetch()}>Try again</Button>}
      />
    );
  }

  const row = listing.data;
  if (!row) {
    return (
      <EmptyState
        icon={SearchX}
        title="Listing not found"
        description="This listing doesn't exist or you don't have permission to manage it."
        action={
          <Button asChild>
            <Link to="/owner">Back to owner dashboard</Link>
          </Button>
        }
      />
    );
  }

  // Only load spaces after the owner-scoped listing query has proved ownership,
  // so another owner's space records are never requested.
  return <OwnedListingEditor ownerId={ownerId} listing={row} />;
}

function OwnedListingEditor({ ownerId, listing }: { ownerId: string; listing: Listing }) {
  const queryClient = useQueryClient();
  const spaces = useQuery(listingSpacesQuery(listing.id));
  const spaceList = spaces.data ?? [];

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["owner-listing", ownerId, listing.id] }),
      queryClient.invalidateQueries({ queryKey: ["owner-listing-spaces", listing.id] }),
      queryClient.invalidateQueries({ queryKey: ["owner-spaces"] }),
      queryClient.invalidateQueries({ queryKey: ["owner-listings", ownerId] }),
    ]);
  }

  return (
    <>
      <PageHeader
        title={listing.title}
        description={`${listing.address}, ${listing.city}`}
        action={<StatusBadge status={listing.status} label={LISTING_STATUS_LABEL[listing.status]} />}
      />

      <div className="space-y-6">
        <ListingForm
          mode="edit"
          ownerId={ownerId}
          listing={listing}
          existingSpaceCount={spaces.isSuccess ? spaceList.length : undefined}
          onSaved={() => {
            void refreshAll();
          }}
        />

        {spaces.isPending ? (
          <LoadingState label="Loading parking spaces…" />
        ) : spaces.isError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
          >
            <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
            <span className="flex-1">
              Parking spaces couldn't be loaded, so space management is unavailable right now.
            </span>
            <Button size="sm" variant="outline" onClick={() => spaces.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <SpaceManager listing={listing} spaces={spaceList} onChanged={refreshAll} />
        )}
      </div>
    </>
  );
}

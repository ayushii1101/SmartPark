import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { ListingForm } from "@/components/smartpark/ListingForm";
import { OwnerGuard } from "@/components/smartpark/OwnerGuard";
import { PageHeader } from "@/components/smartpark/States";

export const Route = createFileRoute("/owner_/listings/new")({
  head: () => ({
    meta: [
      { title: "Create a listing — SmartPark" },
      { name: "description", content: "Create a new parking listing for SmartPark." },
      { property: "og:title", content: "Create a listing — SmartPark" },
      { property: "og:description", content: "Add a new parking listing to SmartPark." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: NewListingPage,
});

function NewListingPage() {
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
          <PageHeader
            title="Create a listing"
            description="Your listing becomes visible to customers as soon as you save it. Add parking spaces so it can be booked."
          />
          <NewListingContent ownerId={userId} />
        </div>
      )}
    </OwnerGuard>
  );
}

function NewListingContent({ ownerId }: { ownerId: string }) {
  const queryClient = useQueryClient();

  return (
    <ListingForm
      mode="create"
      ownerId={ownerId}
      onSaved={() => {
        void queryClient.invalidateQueries({ queryKey: ["owner-listings", ownerId] });
      }}
    />
  );
}

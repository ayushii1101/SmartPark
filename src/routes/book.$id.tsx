import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, CalendarClock, LogIn, SearchX } from "lucide-react";
import { BookingForm, BookingListingSummary } from "@/components/smartpark/BookingForm";
import { EmptyState, LoadingState, PageHeader } from "@/components/smartpark/States";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { listingQuery } from "@/lib/listings";
import { busySlotsQuery, spacesQuery } from "@/lib/bookings";

export const Route = createFileRoute("/book/$id")({
  head: () => ({
    meta: [
      { title: "Book parking — SmartPark" },
      { name: "description", content: "Choose a parking space and time, review the estimate and confirm your booking." },
      { property: "og:title", content: "Book parking — SmartPark" },
      { property: "og:description", content: "Choose a space, pick your times and confirm your booking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BookPage,
});

function BookPage() {
  const { id } = Route.useParams();
  const { user, loading: authLoading } = useAuth();
  const listing = useQuery(listingQuery(id));
  const approved = listing.data?.status === "APPROVED";
  const spaces = useQuery({ ...spacesQuery(id), enabled: approved });
  const busy = useQuery({ ...busySlotsQuery(id), enabled: approved });

  if (authLoading) return <LoadingState label="Checking your session…" />;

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

  const parking = listing.data;
  if (!parking) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={SearchX}
          title="Parking space not found"
          description="This listing doesn't exist, was removed, or isn't available right now."
          action={
            <Button asChild>
              <Link to="/search">Browse parking</Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (parking.status !== "APPROVED") {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={CalendarClock}
          title="Booking isn't available for this listing"
          description="This listing is currently hidden from customers and can't be booked right now."
          action={
            <Button asChild>
              <Link to="/parking/$id" params={{ id: parking.id }}>
                View listing
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={LogIn}
          title="Log in to book this space"
          description="You need a SmartPark account so the booking can be linked to you securely."
          action={
            <Button asChild>
              <Link to="/login" search={{ redirect: `/book/${parking.id}` }}>
                Log in to continue
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  const backLink = (
    <Link
      to="/parking/$id"
      params={{ id: parking.id }}
      className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
    >
      <ArrowLeft className="size-4" aria-hidden /> Back to parking details
    </Link>
  );

  if (spaces.isPending) return <LoadingState label="Loading parking spaces…" />;

  if (spaces.isError) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={AlertTriangle}
          title="Couldn't load parking spaces"
          description={spaces.error.message || "Please try again."}
          action={<Button onClick={() => spaces.refetch()}>Try again</Button>}
        />
      </div>
    );
  }

  const bookableSpaces = spaces.data ?? [];
  if (bookableSpaces.length === 0) {
    return (
      <div className="container-page py-16">
        {backLink}
        <EmptyState
          icon={CalendarClock}
          title="No bookable spaces yet"
          description="The owner hasn't added any active parking spaces to this listing."
          action={
            <Button asChild>
              <Link to="/parking/$id" params={{ id: parking.id }}>
                View listing
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (busy.isPending) return <LoadingState label="Checking availability…" />;

  return (
    <div className="container-page py-8">
      {backLink}
      <PageHeader
        title="Book parking"
        description="Choose a space and time. The database confirms availability and the final price."
      />
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <BookingForm
          listing={parking}
          spaces={bookableSpaces}
          busySlots={busy.data ?? []}
          userId={user.id}
          availabilityUnavailable={busy.isError}
          onRefreshAvailability={() => {
            void busy.refetch();
          }}
        />
        <BookingListingSummary listing={parking} spaceCount={bookableSpaces.length} />
      </div>
    </div>
  );
}

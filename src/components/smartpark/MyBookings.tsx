import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Car, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, PageHeader } from "@/components/smartpark/States";
import { BookingCard } from "@/components/smartpark/BookingCard";
import { UserGuard } from "@/components/smartpark/UserGuard";
import {
  BOOKING_FILTERS,
  bookingCounts,
  filterBookings,
  userBookingsQuery,
  type BookingFilter,
} from "@/lib/bookings";

export function MyBookings() {
  return (
    <UserGuard redirectTo="/bookings">
      {(userId) => <MyBookingsContent userId={userId} />}
    </UserGuard>
  );
}

function MyBookingsSkeleton() {
  return (
    <div role="status" aria-label="Loading your bookings">
      <div className="mb-8 space-y-3">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="mb-6 h-10 w-full max-w-xl rounded-xl" />
      <div className="grid gap-5 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-72 rounded-2xl" />
        ))}
      </div>
      <span className="sr-only">Loading your bookings…</span>
    </div>
  );
}

export function MyBookingsContent({ userId }: { userId: string }) {
  const bookings = useQuery(userBookingsQuery(userId));
  const [filter, setFilter] = useState<BookingFilter>("all");

  if (bookings.isPending) return <MyBookingsSkeleton />;

  if (bookings.isError) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Couldn't load your bookings"
        description={bookings.error.message || "Please try again."}
        action={<Button onClick={() => bookings.refetch()}>Try again</Button>}
      />
    );
  }

  const rows = bookings.data ?? [];
  const counts = bookingCounts(rows);
  const now = new Date();
  const visible = filterBookings(rows, filter, now);
  const sorted = [...visible].sort((a, b) => {
    const aStart = new Date(a.start_time).getTime();
    const bStart = new Date(b.start_time).getTime();
    return filter === "upcoming" || filter === "active" ? aStart - bStart : bStart - aStart;
  });

  return (
    <>
      <PageHeader
        title="My bookings"
        description="View your upcoming, active and past parking bookings."
        action={
          <Button asChild>
            <Link to="/search">
              <Search aria-hidden /> Find parking
            </Link>
          </Button>
        }
      />

      <Tabs value={filter} onValueChange={(value) => setFilter(value as BookingFilter)}>
        <TabsList className="mb-6 flex h-auto w-full flex-wrap justify-start gap-1 p-1 sm:w-auto">
          {BOOKING_FILTERS.map((item) => (
            <TabsTrigger key={item.value} value={item.value} className="px-3 py-1.5">
              {item.label}
              <span className="ml-1.5 text-xs text-muted-foreground">
                {item.value === "all" ? rows.length : counts[item.value]}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {rows.length === 0 ? (
        <EmptyState
          icon={Car}
          title="No bookings yet"
          description="Find a parking space near you and your bookings will appear here."
          action={
            <Button asChild>
              <Link to="/search">
                <Search aria-hidden /> Find parking
              </Link>
            </Button>
          }
        />
      ) : sorted.length === 0 ? (
        <EmptyState
          icon={Car}
          title={`No ${filter} bookings`}
          description="You don't have any bookings in this category yet."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={() => setFilter("all")}>
                View all bookings
              </Button>
              <Button asChild>
                <Link to="/search">
                  <Search aria-hidden /> Find parking
                </Link>
              </Button>
            </div>
          }
        />
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2">
          {sorted.map((booking) => (
            <li key={booking.id}>
              <BookingCard booking={booking} userId={userId} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

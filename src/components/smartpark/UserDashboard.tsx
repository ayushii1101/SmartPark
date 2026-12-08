import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  Car,
  CheckCircle2,
  Clock3,
  Search,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PageHeader, StatCard } from "@/components/smartpark/States";
import { BookingCard } from "@/components/smartpark/BookingCard";
import { UserGuard } from "@/components/smartpark/UserGuard";
import { useAuth } from "@/lib/auth";
import { bookingCounts, recentBookings, userBookingsQuery } from "@/lib/bookings";

export function UserDashboard() {
  return (
    <UserGuard redirectTo="/dashboard">
      {(userId) => <UserDashboardContent userId={userId} />}
    </UserGuard>
  );
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading your dashboard">
      <div className="mb-8 space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-32 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="mb-4 h-6 w-40" />
      <div className="grid gap-5 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, index) => (
          <Skeleton key={index} className="h-72 rounded-2xl" />
        ))}
      </div>
      <span className="sr-only">Loading your dashboard…</span>
    </div>
  );
}

export function UserDashboardContent({ userId }: { userId: string }) {
  const { profileName, user } = useAuth();
  const bookings = useQuery(userBookingsQuery(userId));

  const metadataName =
    typeof user?.user_metadata?.["full_name"] === "string"
      ? user.user_metadata["full_name"].trim()
      : "";
  const name = profileName?.trim() || metadataName;
  const firstName = name ? name.split(/\s+/)[0] : null;

  if (bookings.isPending) return <DashboardSkeleton />;

  if (bookings.isError) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Couldn't load your dashboard"
        description={bookings.error.message || "Please try again."}
        action={<Button onClick={() => bookings.refetch()}>Try again</Button>}
      />
    );
  }

  const rows = bookings.data ?? [];
  const counts = bookingCounts(rows);
  const recent = recentBookings(rows, 4);

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : "Welcome back"}
        description="Here's what's happening with your SmartPark bookings."
        action={
          <Button asChild>
            <Link to="/search">
              <Search aria-hidden /> Find parking
            </Link>
          </Button>
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={CalendarClock} label="Upcoming bookings" value={counts.upcoming} />
        <StatCard icon={Clock3} label="Active bookings" value={counts.active} />
        <StatCard icon={CheckCircle2} label="Completed bookings" value={counts.completed} />
        <StatCard icon={XCircle} label="Cancelled bookings" value={counts.cancelled} />
      </div>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-navy">Recent bookings</h2>
          <p className="text-sm text-muted-foreground">Your latest scheduled parking sessions.</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/bookings">View all bookings</Link>
        </Button>
      </div>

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
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2">
          {recent.map((booking) => (
            <li key={booking.id}>
              <BookingCard booking={booking} userId={userId} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

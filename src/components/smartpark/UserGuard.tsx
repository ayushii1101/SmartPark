import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LogIn } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/smartpark/States";
import { useAuth } from "@/lib/auth";

/**
 * Renders user pages only after the session is known. Row-level security still
 * limits every query and mutation to the signed-in user's own data.
 */
export function UserGuard({
  children,
  redirectTo = "/dashboard",
  title = "Log in to view your bookings",
  description = "Sign in to see your upcoming, active and past SmartPark bookings.",
  actionLabel = "Log in to continue",
}: {
  children: (userId: string) => ReactNode;
  redirectTo?: string;
  title?: string;
  description?: string;
  actionLabel?: string;
}) {
  const { user, loading } = useAuth();

  if (loading) return <LoadingState label="Checking your session…" />;

  if (!user) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={LogIn}
          title={title}
          description={description}
          action={
            <Button asChild>
              <Link to="/login" search={{ redirect: redirectTo }}>
                {actionLabel}
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  return <>{children(user.id)}</>;
}

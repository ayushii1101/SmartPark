import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LogIn, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/smartpark/States";
import { useAuth } from "@/lib/auth";

/**
 * Renders owner-only content after the session and role are known. The database
 * still enforces ownership on every query and mutation; this guard only avoids
 * showing a management UI to users who cannot use it.
 */
export function OwnerGuard({ children }: { children: (userId: string) => ReactNode }) {
  const { user, loading, hasRole } = useAuth();

  if (loading) return <LoadingState label="Checking your session…" />;

  if (!user) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={LogIn}
          title="Log in to manage your parking"
          description="You need an owner account to create and manage SmartPark listings."
          action={
            <Button asChild>
              <Link to="/login" search={{ redirect: "/owner" }}>
                Log in to continue
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (!hasRole("owner")) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={ShieldAlert}
          title="Owner access required"
          description="Your account does not have the owner role, so it can't manage parking listings."
          action={
            <Button asChild>
              <Link to="/search">Browse parking</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return <>{children(user.id)}</>;
}

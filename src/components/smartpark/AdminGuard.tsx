import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LogIn, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/smartpark/States";
import { useAuth } from "@/lib/auth";

/**
 * Renders admin-only content after the session and role are known. The database
 * still enforces admin-only RLS on every query and mutation; this guard only
 * avoids showing a management UI to users who cannot use it.
 */
export function AdminGuard({ children }: { children: (userId: string) => ReactNode }) {
  const { user, loading, hasRole } = useAuth();

  if (loading) return <LoadingState label="Checking your session…" />;

  if (!user) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={LogIn}
          title="Log in to manage feedback"
          description="You need an administrator account to review and respond to feedback."
          action={
            <Button asChild>
              <Link to="/login" search={{ redirect: "/admin" }}>
                Log in to continue
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (!hasRole("admin")) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={ShieldAlert}
          title="Admin access required"
          description="Your account does not have the admin role, so it can't manage feedback."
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

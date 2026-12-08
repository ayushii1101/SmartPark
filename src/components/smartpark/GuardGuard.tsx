import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LogIn, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/smartpark/States";
import { useAuth } from "@/lib/auth";

/**
 * Renders guard-only content after the session and role are known. Every query
 * and verification RPC still enforces the guard role in the database.
 */
export function GuardGuard({ children }: { children: (userId: string) => ReactNode }) {
  const { user, loading, hasRole } = useAuth();

  if (loading) return <LoadingState label="Checking your session…" />;

  if (!user) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={LogIn}
          title="Log in to verify bookings"
          description="Guards sign in with the account created from their owner invitation."
          action={
            <Button asChild>
              <Link to="/login" search={{ redirect: "/guard" }}>
                Log in to continue
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (!hasRole("guard")) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={ShieldAlert}
          title="Guard access required"
          description="Your account does not have the guard role. Ask a parking owner to invite you."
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

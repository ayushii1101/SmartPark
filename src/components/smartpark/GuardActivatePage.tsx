import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2, Loader2, LogIn, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/smartpark/PasswordInput";
import { PageHeader } from "@/components/smartpark/States";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { activateGuardInvite, guardActivationErrorMessage } from "@/lib/guard";

export function GuardActivatePage({ token }: { token: string }) {
  const { user, loading, hasRole, refreshRoles } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const activationPath = `/guard/activate?token=${encodeURIComponent(token)}`;

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password || confirmPassword) {
      if (password.length < 8) {
        setError("Use at least 8 characters for your password.");
        return;
      }
      if (password !== confirmPassword) {
        setError("The passwords do not match.");
        return;
      }
    }

    setBusy(true);
    try {
      if (password) {
        const { error: passwordError } = await supabase.auth.updateUser({ password });
        if (passwordError) throw new Error(passwordError.message);
      }
      await activateGuardInvite(token);
      await refreshRoles();
      setDone(true);
      toast.success("Guard access activated.");
    } catch (caught) {
      setError(guardActivationErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container-page max-w-2xl py-10 sm:py-14">
      <PageHeader
        title="Activate guard access"
        description="Owner invitations let you verify customer bookings. Public signup cannot create guard accounts."
      />

      {!token ? (
        <div
          role="alert"
          className="flex gap-2 rounded-2xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <span>
            This activation link is missing its invitation token. Ask the owner to send a new
            invitation.
          </span>
        </div>
      ) : loading ? (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden /> Checking your
          session…
        </div>
      ) : !user ? (
        <div className="card-surface p-6">
          <h2 className="text-lg font-bold text-navy">Sign in to continue</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Use the exact email address that received the guard invitation. If you are new, open the
            invitation email first to set up your account.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild>
              <Link to="/login" search={{ redirect: activationPath }}>
                <LogIn aria-hidden /> Log in
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/register">Create an account</Link>
            </Button>
          </div>
        </div>
      ) : hasRole("guard") || done ? (
        <div className="card-surface p-6">
          <p className="flex items-center gap-2 text-lg font-bold text-navy">
            <CheckCircle2 className="size-5 text-success" aria-hidden /> Guard access is active
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            You are signed in as {user.email}. You can now verify customer booking QR codes.
          </p>
          <Button className="mt-5" onClick={() => void navigate({ to: "/guard" })}>
            <ShieldCheck aria-hidden /> Open guard dashboard
          </Button>
        </div>
      ) : (
        <form onSubmit={activate} className="card-surface space-y-4 p-6" noValidate>
          <div className="rounded-xl bg-soft px-4 py-3 text-sm">
            <p className="font-semibold text-navy">Signed in as {user.email}</p>
            <p className="mt-0.5 text-muted-foreground">
              The invitation only works for the email address the owner invited.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="guard-password">Set a password (recommended)</Label>
            <PasswordInput
              id="guard-password"
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 8 characters"
            />
            <p className="text-xs text-muted-foreground">
              Leave both password fields blank to keep your existing password.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="guard-password-confirm">Confirm password</Label>
            <PasswordInput
              id="guard-password-confirm"
              autoComplete="new-password"
              minLength={8}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex gap-2 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? (
              <>
                <Loader2 className="animate-spin" aria-hidden /> Activating…
              </>
            ) : (
              <>
                <ShieldCheck aria-hidden /> Activate guard access
              </>
            )}
          </Button>
        </form>
      )}
    </div>
  );
}

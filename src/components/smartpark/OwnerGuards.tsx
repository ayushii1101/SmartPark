import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  MailPlus,
  ShieldCheck,
  ShieldOff,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OwnerGuard } from "@/components/smartpark/OwnerGuard";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { EmptyState, LoadingState, PageHeader } from "@/components/smartpark/States";
import { inviteGuardFn, type InviteGuardResult } from "@/lib/guardInvite";
import {
  OWNER_GUARDS_KEY,
  normalizeGuardEmail,
  ownerActivityErrorMessage,
  ownerGuardsQuery,
  revokeGuard,
  validateGuardEmail,
  type OwnerGuard as OwnerGuardRow,
} from "@/lib/ownerActivity";

const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormatter.format(date);
}

function guardStatusLabel(status: string) {
  switch (status) {
    case "ACCEPTED":
      return "Active";
    case "PENDING":
      return "Invitation pending";
    case "REVOKED":
      return "Invitation revoked";
    case "EXPIRED":
      return "Expired";
    default:
      return status;
  }
}

export function OwnerGuards() {
  return (
    <OwnerGuard>
      {(userId) => (
        <div className="container-page py-8 sm:py-10">
          <OwnerGuardsContent userId={userId} />
        </div>
      )}
    </OwnerGuard>
  );
}

export function OwnerGuardsContent({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const guards = useQuery(ownerGuardsQuery(userId));

  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState<InviteGuardResult | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateGuardEmail(email);
    setEmailError(validation);
    if (validation) return;

    setInviting(true);
    setInviteResult(null);
    try {
      const result = await inviteGuardFn({ data: { email: normalizeGuardEmail(email) } } as never);
      setInviteResult(result);
      setEmail("");
      await queryClient.invalidateQueries({ queryKey: [OWNER_GUARDS_KEY, userId] });
      if (result.emailSent) {
        toast.success("Guard invitation email sent.");
      } else {
        toast.warning("Invitation saved. Share the activation link with the guard.");
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "We couldn't send the invitation.";
      setEmailError(message);
    } finally {
      setInviting(false);
    }
  }

  async function revokeInvitation(row: OwnerGuardRow) {
    if (revokingId) return;
    setRevokingId(row.invitation_id);
    try {
      await revokeGuard(row.invitation_id);
      await queryClient.invalidateQueries({ queryKey: [OWNER_GUARDS_KEY, userId] });
      toast.success(
        row.status === "ACCEPTED"
          ? "Invitation revoked. The access you granted has been removed."
          : "Invitation revoked.",
      );
    } catch (caught) {
      toast.error(ownerActivityErrorMessage(caught));
    } finally {
      setRevokingId(null);
    }
  }

  async function copyLink() {
    if (!inviteResult) return;
    try {
      await navigator.clipboard.writeText(inviteResult.activationUrl);
      toast.success("Activation link copied.");
    } catch {
      toast.error("Could not copy the link. Select it and copy manually.");
    }
  }

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
        <Link to="/owner">
          <ArrowLeft aria-hidden /> Owner dashboard
        </Link>
      </Button>

      <PageHeader
        title="Guards"
        description="Invite guards to verify entry and exit at any SmartPark location you own. Guards cannot see your earnings or manage listings."
      />

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <section className="card-surface h-fit p-5 sm:p-6" aria-labelledby="invite-guard-heading">
          <h2
            id="invite-guard-heading"
            className="flex items-center gap-2 text-lg font-bold text-navy"
          >
            <MailPlus className="size-5 text-primary" aria-hidden /> Invite a guard
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The guard receives an email and activates their own account with a password. Public
            signup cannot create guard accounts.
          </p>

          <form onSubmit={submitInvite} className="mt-5 space-y-3" noValidate>
            <div className="space-y-2">
              <Label htmlFor="guard-email">Guard email address</Label>
              <Input
                id="guard-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError(null);
                }}
                placeholder="guard@example.com"
                aria-invalid={Boolean(emailError)}
                aria-describedby={emailError ? "guard-email-error" : undefined}
              />
              {emailError && (
                <p
                  id="guard-email-error"
                  role="alert"
                  className="text-sm font-medium text-destructive"
                >
                  {emailError}
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={inviting}>
              {inviting ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden /> Sending invitation…
                </>
              ) : (
                <>
                  <MailPlus aria-hidden /> Send invitation
                </>
              )}
            </Button>
          </form>

          {inviteResult && (
            <div className="mt-5 space-y-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm">
              <p className="flex items-start gap-2 font-semibold text-navy">
                {inviteResult.emailSent ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                )}
                <span>{inviteResult.message}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Invitation for <span className="font-semibold">{inviteResult.email}</span>
              </p>
              <div className="flex gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg border bg-background px-3 py-2 font-mono text-[11px] leading-relaxed">
                  {inviteResult.activationUrl}
                </code>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  onClick={() => void copyLink()}
                  aria-label="Copy activation link"
                >
                  <Copy aria-hidden />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                The link only works after the guard signs in with this email address.
              </p>
            </div>
          )}
        </section>

        <section aria-labelledby="guard-list-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="guard-list-heading" className="text-lg font-bold text-navy">
                Your guards
              </h2>
              <p className="text-sm text-muted-foreground">
                Revoking your invitation removes only the access you granted. If another owner has
                also invited this guard, their access remains.
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => guards.refetch()}>
              Refresh
            </Button>
          </div>

          {guards.isPending ? (
            <LoadingState label="Loading your guards…" />
          ) : guards.isError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
            >
              <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
              <span className="flex-1">{guards.error.message}</span>
              <Button size="sm" variant="outline" onClick={() => guards.refetch()}>
                Retry
              </Button>
            </div>
          ) : (guards.data ?? []).length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No guards invited yet"
              description="Invite a guard by email. They activate their own account and can then verify bookings at any SmartPark location."
            />
          ) : (
            <ul className="grid gap-3">
              {(guards.data ?? []).map((row) => {
                const active = row.status === "ACCEPTED";
                const canRevoke = row.status === "ACCEPTED" || row.status === "PENDING";
                return (
                  <li key={row.invitation_id} className="card-surface p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className={`grid size-10 shrink-0 place-items-center rounded-xl ${active ? "bg-success-soft text-success" : "bg-soft text-navy"}`}
                        >
                          {active ? (
                            <ShieldCheck className="size-5" aria-hidden />
                          ) : (
                            <UserRound className="size-5" aria-hidden />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-navy">
                            {row.guard_name || row.email}
                          </p>
                          {row.guard_name && (
                            <p className="truncate text-xs text-muted-foreground">{row.email}</p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <StatusBadge status={row.status} label={guardStatusLabel(row.status)} />
                            <span className="text-xs text-muted-foreground">
                              {active
                                ? `Active since ${formatDateTime(row.accepted_at)}`
                                : row.status === "PENDING"
                                  ? `Expires ${formatDateTime(row.expires_at)}`
                                  : `Invited ${formatDateTime(row.invited_at)}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      {canRevoke && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:border-destructive/40 hover:bg-danger-soft hover:text-destructive"
                          disabled={revokingId !== null}
                          onClick={() => void revokeInvitation(row)}
                        >
                          {revokingId === row.invitation_id ? (
                            <Loader2 className="animate-spin" aria-hidden />
                          ) : (
                            <ShieldOff aria-hidden />
                          )}
                          {row.status === "PENDING" ? "Revoke invite" : "Revoke invitation"}
                        </Button>
                      )}
                    </div>

                    {row.status === "PENDING" && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Clock className="size-3.5" aria-hidden /> Waiting for the guard to sign in
                        and activate access.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

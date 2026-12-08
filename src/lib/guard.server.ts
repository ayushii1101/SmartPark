import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getRequest } from "@tanstack/react-start/server";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

const db = supabaseAdmin;

const GUARD_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type InviteGuardResult = {
  email: string;
  emailSent: boolean;
  activationUrl: string;
  message: string;
};

function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function requestOrigin(): string {
  const configured = process.env["APP_URL"] || process.env["PUBLIC_APP_URL"];
  if (configured) return configured.replace(/\/+$/, "");

  const request = getRequest();
  const headers = request.headers;
  let protocol = "https";
  let host = "";
  try {
    const url = new URL(request.url);
    protocol = url.protocol.replace(":", "");
    host = url.host;
  } catch {
    // fall through to headers
  }
  protocol = headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || protocol;
  host = headers.get("x-forwarded-host")?.split(",")[0]?.trim() || headers.get("host") || host;
  return host ? `${protocol}://${host}` : "";
}

function activationUrlFor(token: string): string {
  const origin = requestOrigin();
  if (!origin) throw new Error("Could not determine the activation link origin.");
  return `${origin}/guard/activate?token=${encodeURIComponent(token)}`;
}

async function assertOwner(ownerId: string) {
  const { data, error } = await db
    .from("user_roles")
    .select("id")
    .eq("user_id", ownerId)
    .eq("role", "owner")
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new Error("Owner access required to invite guards.");
}

function isAlreadyRegistered(
  error: { message?: string | undefined; code?: string | undefined } | null,
): boolean {
  const message = error?.message ?? "";
  return /already registered|already been registered|user already exists|email exists|duplicate/i.test(
    message,
  );
}

/**
 * Creates or refreshes a guard invitation and sends the guard an email.
 *
 * New addresses use Supabase's invite email. Addresses that already have an
 * account cannot receive an invite email, so a magic link is sent instead. If
 * email delivery is unavailable, the owner receives the activation URL to share
 * manually; that URL still requires the guard to sign in as the invited email.
 */
export async function inviteGuard(ownerId: string, rawEmail: unknown): Promise<InviteGuardResult> {
  await assertOwner(ownerId);

  const email = normalizeEmail(rawEmail);
  if (!email || email.length > 254 || !GUARD_EMAIL_RE.test(email)) {
    throw new Error("Enter a valid email address.");
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const activationUrl = activationUrlFor(rawToken);

  const { data: existing, error: existingError } = await db
    .from("guard_invitations")
    .select("id")
    .eq("invited_by", ownerId)
    .eq("status", "PENDING")
    .ilike("email", email)
    .maybeSingle();

  if (existingError) throw new Error(existingError.message);

  if (existing?.id) {
    const { error } = await db
      .from("guard_invitations")
      .update({
        token_hash: tokenHash,
        email,
        created_at: new Date().toISOString(),
        expires_at: expiresAt,
        revoked_at: null,
        accepted_at: null,
        accepted_by: null,
      })
      .eq("id", existing.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await db.from("guard_invitations").insert({
      invited_by: ownerId,
      email,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });
    if (error) throw new Error(error.message);
  }

  let emailSent = false;
  let message =
    "Invitation created. Share the activation link below with the guard because email delivery is unavailable.";

  try {
    const { error } = await db.auth.admin.inviteUserByEmail(email, {
      redirectTo: activationUrl,
    });
    if (!error) {
      emailSent = true;
      message = "Guard invitation email sent.";
    } else if (isAlreadyRegistered(error)) {
      emailSent = await sendExistingUserMagicLink(email, activationUrl);
      message = emailSent
        ? "Guard invitation email sent."
        : "This email already has an account and the email could not be sent. Share the activation link below.";
    } else {
      message = `The invitation is saved, but the email could not be sent (${error.message}). Share the activation link below.`;
    }
  } catch (caught) {
    const reason = caught instanceof Error ? caught.message : "unknown error";
    message = `The invitation is saved, but the email could not be sent (${reason}). Share the activation link below.`;
  }

  return { email, emailSent, activationUrl, message };
}

/**
 * Existing accounts cannot be invited again, so send a magic link whose
 * redirect lands on our activation page with the invitation token intact.
 */
async function sendExistingUserMagicLink(email: string, activationUrl: string): Promise<boolean> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return false;

  try {
    const client = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await client.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: activationUrl,
      },
    });
    return !error;
  } catch {
    return false;
  }
}

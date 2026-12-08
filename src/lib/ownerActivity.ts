import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errorMessage";
import type { Database } from "@/integrations/supabase/types";
import { guardErrorMessage } from "@/lib/guard";

type Functions = Database["public"]["Functions"];

export type OwnerParkingStats = Functions["owner_parking_stats"]["Returns"][number];
export type OwnerParkingActivity = Functions["owner_parking_activity"]["Returns"][number];
export type OwnerGuard = Functions["owner_list_guards"]["Returns"][number];

export const OWNER_ACTIVITY_STATS_KEY = "owner-activity-stats";
export const OWNER_ACTIVITY_KEY = "owner-activity";
export const OWNER_GUARDS_KEY = "owner-guards";

export const ownerActivityStatsQuery = (ownerId: string) =>
  queryOptions({
    queryKey: [OWNER_ACTIVITY_STATS_KEY, ownerId],
    enabled: Boolean(ownerId),
    refetchInterval: 30_000,
    queryFn: async (): Promise<OwnerParkingStats> => {
      const { data, error } = await supabase.rpc("owner_parking_stats");
      if (error) throw new Error(ownerActivityErrorMessage(error));
      return data?.[0] ?? { today_entries: 0, currently_parked: 0, today_exits: 0 };
    },
  });

export const ownerActivityQuery = (ownerId: string, limit = 200) =>
  queryOptions({
    queryKey: [OWNER_ACTIVITY_KEY, ownerId, limit],
    enabled: Boolean(ownerId),
    refetchInterval: 30_000,
    queryFn: async (): Promise<OwnerParkingActivity[]> => {
      const { data, error } = await supabase.rpc("owner_parking_activity", { _limit: limit });
      if (error) throw new Error(ownerActivityErrorMessage(error));
      return data ?? [];
    },
  });

export const ownerGuardsQuery = (ownerId: string) =>
  queryOptions({
    queryKey: [OWNER_GUARDS_KEY, ownerId],
    enabled: Boolean(ownerId),
    queryFn: async (): Promise<OwnerGuard[]> => {
      const { data, error } = await supabase.rpc("owner_list_guards");
      if (error) throw new Error(ownerActivityErrorMessage(error));
      return data ?? [];
    },
  });

export async function revokeGuard(invitationId: string): Promise<void> {
  const { error } = await supabase.rpc("owner_revoke_guard", { _invitation_id: invitationId });
  if (error) throw new Error(ownerActivityErrorMessage(error));
}

export function ownerActivityErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  if (/owner access required|only owners/i.test(message)) {
    return "Owner access is required to manage this.";
  }
  if (/invitation not found/i.test(message)) {
    return "That guard invitation was not found, or it does not belong to you.";
  }
  if (/jwt|session|unauthorized|not authenticated/i.test(message)) {
    return "Your session has expired. Please log in again.";
  }
  if (/permission denied|row-level security/i.test(message)) {
    return "You do not have permission to view this activity.";
  }
  return guardErrorMessage(error);
}

/** Normalizes an owner-entered guard email address. */
export function normalizeGuardEmail(value: string): string {
  return value.trim().toLowerCase();
}

const GUARD_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateGuardEmail(value: string): string | null {
  const email = normalizeGuardEmail(value);
  if (!email) return "Enter the guard's email address.";
  if (email.length > 254 || !GUARD_EMAIL_RE.test(email)) {
    return "Enter a valid email address.";
  }
  return null;
}

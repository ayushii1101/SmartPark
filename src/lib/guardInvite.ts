import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type InviteGuardResult = {
  email: string;
  emailSent: boolean;
  activationUrl: string;
  message: string;
};

export const inviteGuardFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }): Promise<InviteGuardResult> => {
    const email = (data as { email?: unknown } | undefined)?.email;
    if (!email || typeof email !== "string") throw new Error("Enter a valid email address.");
    const { inviteGuard } = await import("./guard.server");
    return inviteGuard(context.userId, email);
  });

import { useEffect, useState, type FormEvent } from "react";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

function friendlyError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("expired")) {
    return "That code has expired. Request a new code and try again.";
  }
  if (
    normalized.includes("invalid") ||
    normalized.includes("token") ||
    normalized.includes("otp")
  ) {
    return "That code is invalid. Check the email and try again.";
  }
  if (normalized.includes("rate") || normalized.includes("too many")) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  return message;
}

export function VerifyEmailForm({ email, onVerified }: { email: string; onVerified: () => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!/^\d{6}$/.test(token)) {
      setError("Enter the 6-digit code from your email.");
      return;
    }

    setVerifying(true);
    const { data, error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "signup",
    });

    if (verifyError) {
      setVerifying(false);
      setError(friendlyError(verifyError.message));
      return;
    }

    if (!data.session) {
      // The auth state listener may persist the session before verifyOtp resolves.
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        setVerifying(false);
        setError("We could not start your session. Please log in to continue.");
        return;
      }
    }

    setVerifying(false);
    onVerified();
  };

  const resend = async () => {
    if (resending || cooldown > 0) return;

    setResending(true);
    setError(null);
    const { error: resendError } = await supabase.auth.resend({ type: "signup", email });
    setResending(false);

    if (resendError) {
      setError(friendlyError(resendError.message));
      return;
    }

    setCooldown(RESEND_COOLDOWN_SECONDS);
    toast.success("A new verification code is on its way.");
  };

  return (
    <div>
      <div className="flex flex-col items-center text-center">
        <MailCheck className="size-12 text-primary" aria-hidden />
        <p className="mt-4 text-sm text-muted-foreground">
          Enter the 6-digit code we sent to <span className="font-semibold text-navy">{email}</span>
          .
        </p>
      </div>

      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <div className="flex justify-center">
          <label htmlFor="verification-code" className="sr-only">
            Verification code
          </label>
          <InputOTP
            id="verification-code"
            aria-label="Verification code"
            value={token}
            onChange={(value) => {
              setToken(value);
              if (error) setError(null);
            }}
            maxLength={OTP_LENGTH}
            pattern={REGEXP_ONLY_DIGITS}
            inputMode="numeric"
            autoComplete="one-time-code"
            disabled={verifying}
            containerClassName="justify-center"
          >
            <InputOTPGroup className="gap-2">
              {Array.from({ length: OTP_LENGTH }).map((_, index) => (
                <InputOTPSlot
                  key={index}
                  index={index}
                  className="h-12 w-11 rounded-xl border text-lg font-semibold"
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
        </div>

        {error && (
          <p role="alert" className="text-center text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        <Button
          type="submit"
          className="w-full"
          disabled={verifying || token.length !== OTP_LENGTH}
        >
          {verifying ? "Verifying…" : "Verify email"}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-muted-foreground">
        Didn't get the code?{" "}
        <button
          type="button"
          onClick={resend}
          disabled={resending || cooldown > 0}
          className="font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-60"
        >
          {resending ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
        </button>
      </p>
    </div>
  );
}

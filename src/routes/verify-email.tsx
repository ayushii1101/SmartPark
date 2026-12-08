import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AuthShell } from "@/components/smartpark/AuthShell";
import { VerifyEmailForm } from "@/components/smartpark/VerifyEmailForm";
import { Button } from "@/components/ui/button";

type Search = { email?: string | undefined };

export const Route = createFileRoute("/verify-email")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    email: typeof s["email"] === "string" && s["email"].includes("@") ? s["email"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Verify your email — SmartPark" },
      {
        name: "description",
        content:
          "Enter the verification code sent to your email to finish creating your SmartPark account.",
      },
      { property: "og:title", content: "Verify your email — SmartPark" },
      { property: "og:description", content: "Enter your SmartPark verification code." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: VerifyEmail,
});

function VerifyEmail() {
  const { email } = Route.useSearch();
  const navigate = useNavigate();

  if (!email) {
    return (
      <AuthShell title="Verify your email" subtitle="We couldn't find an email address to verify.">
        <div className="text-center">
          <p className="text-sm text-muted-foreground">
            Start by creating an account, then enter the code we send you.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/register">Create an account</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Check your email for the verification code"
      subtitle={`We sent a 6-digit code to ${email}.`}
      footer={
        <>
          Wrong email?{" "}
          <Link to="/register" className="font-semibold text-primary hover:underline">
            Sign up again
          </Link>
        </>
      }
    >
      <VerifyEmailForm
        email={email}
        onVerified={() => {
          void navigate({ to: "/dashboard" });
        }}
      />
    </AuthShell>
  );
}

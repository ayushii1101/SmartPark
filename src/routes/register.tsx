import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Building2, Car } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AuthShell } from "@/components/smartpark/AuthShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/smartpark/PasswordInput";
import { cn } from "@/lib/utils";

type Search = { role?: "user" | "owner" | undefined };

export const Route = createFileRoute("/register")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    role: s["role"] === "owner" ? "owner" : s["role"] === "user" ? "user" : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Create an account — SmartPark" },
      {
        name: "description",
        content: "Sign up to book parking or list your parking space on SmartPark.",
      },
      { property: "og:title", content: "Join SmartPark" },
      { property: "og:description", content: "Book parking or earn from your space." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Register,
});

function Register() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [role, setRole] = useState<"user" | "owner">(search.role ?? "user");
  const [form, setForm] = useState({ full_name: "", phone: "", email: "", password: "" });
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.password.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        emailRedirectTo: window.location.origin + "/dashboard",
        data: { full_name: form.full_name, phone: form.phone, role },
      },
    });
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    void navigate({ to: "/verify-email", search: { email: form.email } });
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <AuthShell
      title="Create your account"
      subtitle="Join SmartPark in under a minute"
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <fieldset className="mb-5">
        <legend className="mb-2 text-sm font-medium">I want to</legend>
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              { v: "user", icon: Car, label: "Find parking" },
              { v: "owner", icon: Building2, label: "List my parking" },
            ] as const
          ).map((o) => (
            <button
              key={o.v}
              type="button"
              aria-pressed={role === o.v}
              onClick={() => setRole(o.v)}
              className={cn(
                "flex flex-col items-center gap-2 rounded-xl border-2 p-4 text-sm font-semibold transition-colors",
                role === o.v
                  ? "border-primary bg-soft text-navy"
                  : "border-border hover:border-primary/40",
              )}
            >
              <o.icon className="size-5 text-primary" aria-hidden />
              {o.label}
            </button>
          ))}
        </div>
      </fieldset>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="name">Full name</Label>
          <Input
            id="name"
            required
            autoComplete="name"
            value={form.full_name}
            onChange={set("full_name")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">Phone</Label>
          <Input
            id="phone"
            type="tel"
            autoComplete="tel"
            value={form.phone}
            onChange={set("phone")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={form.email}
            onChange={set("email")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            id="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={form.password}
            onChange={set("password")}
          />
        </div>
        <Button type="submit" className="w-full" disabled={loading}>
          {loading
            ? "Creating account…"
            : role === "owner"
              ? "Create owner account"
              : "Create account"}
        </Button>
      </form>
    </AuthShell>
  );
}

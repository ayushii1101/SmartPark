import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Mail, MapPin, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "Contact SmartPark" },
      { name: "description", content: "Get in touch with the SmartPark team for support, partnerships, or feedback." },
      { property: "og:title", content: "Contact SmartPark" },
      { property: "og:description", content: "We're here to help with bookings, listings, and partnerships." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Contact,
});

function Contact() {
  const [sent, setSent] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSent(true);
    toast.success("Thanks! Your message has been noted.");
  };
  return (
    <div className="container-page grid gap-12 py-16 lg:grid-cols-2">
      <div>
        <h1 className="text-4xl font-extrabold text-navy sm:text-5xl">Let's talk</h1>
        <p className="mt-4 text-lg text-muted-foreground">Questions about a booking or listing? We'd love to help.</p>
        <ul className="mt-8 space-y-4 text-sm">
          <li className="flex items-center gap-3"><Mail className="size-5 text-primary" aria-hidden /> support@smartpark.example</li>
          <li className="flex items-center gap-3"><Phone className="size-5 text-primary" aria-hidden /> +91 00000 00000</li>
          <li className="flex items-center gap-3"><MapPin className="size-5 text-primary" aria-hidden /> Bengaluru, India</li>
        </ul>
      </div>
      <form onSubmit={submit} className="card-surface space-y-4 p-6 sm:p-8">
        <div className="space-y-2"><Label htmlFor="c-name">Name</Label><Input id="c-name" required /></div>
        <div className="space-y-2"><Label htmlFor="c-email">Email</Label><Input id="c-email" type="email" required /></div>
        <div className="space-y-2"><Label htmlFor="c-msg">Message</Label><Textarea id="c-msg" rows={5} required className="rounded-xl" /></div>
        <Button type="submit" className="w-full" disabled={sent}>{sent ? "Message sent" : "Send message"}</Button>
      </form>
    </div>
  );
}

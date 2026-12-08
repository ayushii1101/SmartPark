import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, Car, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About SmartPark" },
      { name: "description", content: "SmartPark connects parking space owners with drivers looking for secure, convenient parking." },
      { property: "og:title", content: "About SmartPark" },
      { property: "og:description", content: "Our mission: make parking simple for drivers and rewarding for owners." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: About,
});

const pillars = [
  { icon: Car, title: "For drivers", text: "Find a guaranteed spot near where you're going, with clear prices." },
  { icon: Building2, title: "For owners", text: "Earn from unused driveways, garages, and lots — on your terms." },
  { icon: ShieldCheck, title: "Built on trust", text: "Listings are moderated and bookings can never overlap." },
];

function About() {
  return (
    <div className="container-page py-16">
      <div className="max-w-3xl">
        <h1 className="text-4xl font-extrabold text-navy sm:text-5xl">Making every parking space count</h1>
        <p className="mt-5 text-lg text-muted-foreground">
          Cities don't lack parking — they lack a way to find it. SmartPark connects people who have space with
          people who need it, so everyone spends less time circling and more time getting on with their day.
        </p>
      </div>
      <div className="mt-12 grid gap-5 md:grid-cols-3">
        {pillars.map((p) => (
          <div key={p.title} className="card-surface p-6">
            <span className="grid size-12 place-items-center rounded-2xl bg-soft text-primary">
              <p.icon className="size-6" aria-hidden />
            </span>
            <h2 className="mt-5 text-lg font-bold">{p.title}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{p.text}</p>
          </div>
        ))}
      </div>
      <Button asChild size="lg" className="mt-12">
        <Link to="/search">Start searching</Link>
      </Button>
    </div>
  );
}

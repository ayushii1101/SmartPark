import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  CalendarClock,
  IndianRupee,
  KeyRound,
  Search,
  ShieldCheck,
  Star,
  Wallet,
} from "lucide-react";
import heroImg from "@/assets/hero-parking.jpg";
import { Button } from "@/components/ui/button";
import { SearchBar } from "@/components/smartpark/SearchBar";
import { useAuth } from "@/lib/auth";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "SmartPark — Find Parking. Rent Parking. Park Smarter." },
      {
        name: "description",
        content:
          "Book secure parking spaces from nearby owners in just a few clicks, or earn by listing your own.",
      },
      { property: "og:title", content: "SmartPark — Park Smarter" },
      {
        property: "og:description",
        content: "Book secure parking spaces from nearby owners in just a few clicks.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const features = [
  {
    icon: ShieldCheck,
    title: "Verified spaces",
    text: "Browse parking spaces listed directly by local owners.",
  },
  {
    icon: CalendarClock,
    title: "Book in seconds",
    text: "Pick a spot, choose your time, and you're set — no double bookings.",
  },
  {
    icon: IndianRupee,
    title: "Transparent pricing",
    text: "See the exact total before you confirm. No hidden fees.",
  },
  {
    icon: Wallet,
    title: "Earn from your space",
    text: "Turn an unused driveway or garage into steady monthly income.",
  },
];

const stats = [
  { value: "Live", label: "Listings publish instantly" },
  { value: "24/7", label: "Book anytime" },
  { value: "0", label: "Double bookings" },
  { value: "3", label: "Steps to park" },
];

const steps = [
  {
    icon: Search,
    title: "Search",
    text: "Enter your city or area, then compare verified spaces, prices and ratings side by side.",
  },
  {
    icon: CalendarCheck,
    title: "Book",
    text: "Choose your space and time, review the exact total, and pay securely in a few taps.",
  },
  {
    icon: KeyRound,
    title: "Park",
    text: "Follow the access details in your booking and park with confidence — no circling the block.",
  },
];

const testimonials = [
  {
    name: "Priya S.",
    role: "Daily commuter",
    text: "I stopped circling the block. I book my spot near the office the night before.",
  },
  {
    name: "Rahul M.",
    role: "Space owner",
    text: "My empty driveway now pays for itself every month. Setup took ten minutes.",
  },
  {
    name: "Ananya K.",
    role: "Weekend traveller",
    text: "Clear prices and an easy cancel button — exactly how parking should work.",
  },
];

const faqs = [
  {
    q: "How do I book a parking space?",
    a: "Search your area, open a listing, choose a free space and your start and end time, review the total, and confirm.",
  },
  {
    q: "Can I cancel a booking?",
    a: "Yes. Any confirmed booking can be cancelled from My Bookings until its start time.",
  },
  {
    q: "How do I list my parking?",
    a: "Register as an owner, add your listing with photos and pricing, and it goes live immediately.",
  },
  {
    q: "Is my booking guaranteed?",
    a: "Yes. Our system checks every booking against existing ones, so the same space can never be booked twice for the same time.",
  },
];

function Landing() {
  const navigate = useNavigate();
  const { user, hasRole } = useAuth();
  const isOwner = Boolean(user && hasRole("owner"));
  return (
    <>
      <section className="bg-gradient-to-b from-soft to-background">
        <div className="container-page grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-background px-3 py-1.5 text-xs font-semibold text-navy shadow-soft">
              <BadgeCheck className="size-4 text-primary" aria-hidden /> Trusted parking, verified
              owners
            </span>
            <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] text-navy sm:text-5xl lg:text-6xl">
              Find Parking. Rent Parking. <span className="text-primary">Park Smarter.</span>
            </h1>
            <p className="mt-5 max-w-lg text-lg text-muted-foreground">
              Book secure parking spaces from nearby owners in just a few clicks.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/search">Find Parking</Link>
              </Button>
              {isOwner ? (
                <Button asChild size="lg" variant="outline">
                  <Link to="/owner/listings/new">List Your Parking</Link>
                </Button>
              ) : (
                <Button asChild size="lg" variant="outline">
                  <Link to="/register" search={{ role: "owner" }}>
                    List Your Parking
                  </Link>
                </Button>
              )}
            </div>
          </div>
          <div className="relative">
            <img
              src={heroImg}
              alt="Cars parked in marked bays with a phone showing a map pin"
              width={1280}
              height={960}
              className="w-full rounded-3xl shadow-lift"
            />
          </div>
        </div>
        <div className="container-page pb-16">
          <SearchBar
            size="lg"
            onSearch={({ q, city }) =>
              navigate({ to: "/search", search: { q: q || undefined, city: city || undefined } })
            }
          />
        </div>
      </section>

      <section className="container-page py-20">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-extrabold text-navy sm:text-4xl">
            Parking, without the hassle
          </h2>
          <p className="mt-3 text-muted-foreground">
            Everything you need to park — or earn from your space.
          </p>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => (
            <div key={f.title} className="card-surface card-hover p-6">
              <span className="grid size-12 place-items-center rounded-2xl bg-soft text-primary">
                <f.icon className="size-6" aria-hidden />
              </span>
              <h3 className="mt-5 text-lg font-bold">{f.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-surface">
        <div className="container-page py-20">
          <div className="max-w-2xl">
            <span className="text-xs font-bold uppercase tracking-widest text-primary">
              How it works
            </span>
            <h2 className="mt-2 text-3xl font-extrabold text-navy sm:text-4xl">
              From search to parked in three steps
            </h2>
            <p className="mt-3 text-muted-foreground">
              No phone calls, no guesswork — just a confirmed space waiting for you.
            </p>
          </div>
          <ol className="mt-10 grid gap-5 md:grid-cols-3">
            {steps.map((s, index) => (
              <li key={s.title} className="card-surface relative overflow-hidden p-6">
                <span
                  aria-hidden
                  className="pointer-events-none absolute -right-1 -top-4 font-display text-6xl font-extrabold text-primary/10"
                >
                  {index + 1}
                </span>
                <span className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-soft">
                  <s.icon className="size-6" aria-hidden />
                </span>
                <h3 className="mt-5 text-lg font-bold">{s.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-navy-surface text-navy-surface-foreground">
        <div className="container-page grid grid-cols-2 gap-8 py-14 lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="text-center">
              <div className="font-display text-4xl font-extrabold">{s.value}</div>
              <div className="mt-1 text-sm opacity-80">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="container-page py-20">
        <h2 className="text-3xl font-extrabold text-navy sm:text-4xl">
          Loved by drivers and owners
        </h2>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {testimonials.map((t) => (
            <figure key={t.name} className="card-surface p-6">
              <div className="flex gap-0.5" aria-label="5 out of 5 stars">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="size-4 fill-warning text-warning" aria-hidden />
                ))}
              </div>
              <blockquote className="mt-4 text-foreground">"{t.text}"</blockquote>
              <figcaption className="mt-5 text-sm">
                <span className="font-bold">{t.name}</span>
                <span className="text-muted-foreground"> · {t.role}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="container-page pb-20">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-navy px-6 py-12 text-center text-primary-foreground shadow-lift sm:px-12 sm:py-16">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-12 -top-12 size-44 rounded-full bg-white/10"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-20 -left-12 size-56 rounded-full bg-white/5"
          />
          <h2 className="relative font-display text-3xl font-extrabold sm:text-4xl">
            Ready to park smarter?
          </h2>
          <p className="relative mx-auto mt-3 max-w-xl text-primary-foreground/85">
            Find a verified space near you, or turn your empty driveway into extra income.
          </p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg" variant="secondary">
              <Link to="/search">
                Find parking <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-white/40 bg-transparent text-primary-foreground hover:bg-white/10 hover:text-primary-foreground"
            >
              {isOwner ? (
                <Link to="/owner/listings/new">List your parking</Link>
              ) : (
                <Link to="/register" search={{ role: "owner" }}>
                  List your parking
                </Link>
              )}
            </Button>
          </div>
        </div>
      </section>

      <section className="bg-surface">
        <div className="container-page grid gap-10 py-20 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <h2 className="text-3xl font-extrabold text-navy sm:text-4xl">
              Frequently asked questions
            </h2>
            <p className="mt-3 text-muted-foreground">
              Still curious?{" "}
              <Link to="/contact" className="font-semibold text-primary hover:underline">
                Contact us
              </Link>
              .
            </p>
          </div>
          <Accordion type="single" collapsible className="card-surface px-6">
            {faqs.map((f, i) => (
              <AccordionItem key={f.q} value={`f${i}`}>
                <AccordionTrigger className="text-left text-base font-semibold">
                  {f.q}
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>
    </>
  );
}

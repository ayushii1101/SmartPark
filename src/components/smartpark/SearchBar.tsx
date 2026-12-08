import { useState, type FormEvent } from "react";
import { MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";

export function SearchBar({
  initialQuery = "",
  initialCity = "",
  onSearch,
  size = "default",
}: {
  initialQuery?: string;
  initialCity?: string;
  onSearch: (v: { q: string; city: string }) => void;
  size?: "default" | "lg";
}) {
  const [q, setQ] = useState(initialQuery);
  const [city, setCity] = useState(initialCity);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch({ q: q.trim(), city: city.trim() });
  };
  const h = size === "lg" ? "h-14" : "h-12";
  return (
    <form
      onSubmit={submit}
      role="search"
      className="flex flex-col gap-2 rounded-2xl border bg-card p-2 shadow-card sm:flex-row sm:items-center"
    >
      <label className={`flex flex-1 items-center gap-2.5 rounded-xl px-3 ${h} focus-within:bg-soft`}>
        <Search className="size-4 text-muted-foreground" aria-hidden />
        <span className="sr-only">Search parking</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name or area"
          className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div className="hidden h-8 w-px bg-border sm:block" aria-hidden />
      <label className={`flex flex-1 items-center gap-2.5 rounded-xl px-3 ${h} focus-within:bg-soft`}>
        <MapPin className="size-4 text-muted-foreground" aria-hidden />
        <span className="sr-only">City</span>
        <input
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="City"
          className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </label>
      <Button type="submit" size={size === "lg" ? "lg" : "default"} className={h}>
        <Search aria-hidden /> Find Parking
      </Button>
    </form>
  );
}

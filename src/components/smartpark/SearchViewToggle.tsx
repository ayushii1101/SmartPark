import { List, Map as MapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export type SearchView = "list" | "map";

export function SearchViewToggle({
  value,
  onChange,
}: {
  value: SearchView;
  onChange: (view: SearchView) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Result view"
      className="inline-flex items-center gap-1 rounded-xl border bg-background p-1"
    >
      <Button
        type="button"
        size="sm"
        variant={value === "list" ? "default" : "ghost"}
        aria-pressed={value === "list"}
        onClick={() => onChange("list")}
      >
        <List aria-hidden /> List
      </Button>
      <Button
        type="button"
        size="sm"
        variant={value === "map" ? "default" : "ghost"}
        aria-pressed={value === "map"}
        onClick={() => onChange("map")}
      >
        <MapIcon aria-hidden /> Map
      </Button>
    </div>
  );
}

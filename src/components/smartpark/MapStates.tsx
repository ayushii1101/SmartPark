import { AlertTriangle, Loader2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";

export function MapLoading({ label = "Loading map…" }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex min-h-48 items-center justify-center gap-3 rounded-2xl border bg-soft text-muted-foreground"
    >
      <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export function MapFallback({
  title,
  description,
  onRetry,
}: {
  title: string;
  description: string;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <div
      role="status"
      className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border bg-soft px-6 py-8 text-center"
    >
      <span className="grid size-11 place-items-center rounded-2xl bg-background text-primary shadow-soft">
        <MapPin className="size-5" aria-hidden />
      </span>
      <p className="flex items-center gap-2 font-semibold text-navy">
        <AlertTriangle className="size-4 text-warning" aria-hidden /> {title}
      </p>
      <p className="max-w-md text-sm text-muted-foreground">{description}</p>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

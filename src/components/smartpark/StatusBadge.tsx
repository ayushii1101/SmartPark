import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badge = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide",
  {
    variants: {
      tone: {
        success: "bg-success-soft text-success",
        warning: "bg-warning-soft text-warning",
        danger: "bg-danger-soft text-destructive",
        info: "bg-soft text-navy",
        neutral: "bg-muted text-muted-foreground",
      },
    },
  },
);

const toneFor: Record<string, "success" | "warning" | "danger" | "info" | "neutral"> = {
  APPROVED: "success",
  ACCEPTED: "success",
  CONFIRMED: "success",
  PAID: "success",
  COMPLETED: "info",
  RESOLVED: "success",
  ACTIVE: "success",
  PARKED: "success",
  PENDING: "warning",
  NOT_ENTERED: "warning",
  AWAITING_PAYMENT: "warning",
  PAYMENT_PROCESSING: "warning",
  PROCESSING: "warning",
  OPEN: "warning",
  REJECTED: "danger",
  REVOKED: "danger",
  CANCELLED: "danger",
  FAILED: "danger",
  PAYMENT_FAILED: "danger",
  EXPIRED: "danger",
  RECONCILIATION_REQUIRED: "danger",
  REQUIRES_RECONCILIATION: "danger",
  INACTIVE: "neutral",
  EXITED: "neutral",
  DISMISSED: "neutral",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  const tone = toneFor[status] ?? "neutral";
  const labels: Record<string, string> = {
    AWAITING_PAYMENT: "Awaiting payment",
    PAYMENT_PROCESSING: "Payment processing",
    PAYMENT_FAILED: "Payment failed",
    RECONCILIATION_REQUIRED: "Needs reconciliation",
    REQUIRES_RECONCILIATION: "Needs reconciliation",
    NOT_ENTERED: "Not entered",
    PARKED: "Parked",
    EXITED: "Exited",
  };
  return (
    <span className={cn(badge({ tone }), className)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label ?? labels[status] ?? status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

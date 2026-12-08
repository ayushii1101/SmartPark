import { useEffect, useState } from "react";
import { Copy, Loader2, QrCode, ShieldAlert } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/smartpark/Modal";
import { bookingQrErrorMessage, getBookingQrToken } from "@/lib/bookings";

/**
 * Shows the durable booking entry QR code. The token is fetched from an
 * authenticated RPC and is never derived or cached in local storage.
 */
export function BookingQrModal({
  bookingId,
  reference,
  open,
  onOpenChange,
}: {
  bookingId: string;
  reference: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setToken(null);

    getBookingQrToken(bookingId)
      .then((value) => {
        if (!cancelled) setToken(value);
      })
      .catch((caught) => {
        if (!cancelled) setError(bookingQrErrorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookingId, open]);

  async function copyToken() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      toast.success("Entry code copied.");
    } catch {
      toast.error("Could not copy the code. Select and copy it manually.");
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Entry QR code"
      description={`Show this code to the guard for booking #${reference}.`}
      footer={
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Close
        </Button>
      }
    >
      {loading && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden /> Loading your entry
          code…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex gap-2 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {token && !loading && (
        <div className="space-y-4">
          <div className="flex justify-center rounded-2xl border bg-white p-5">
            <QRCodeSVG
              value={token}
              size={232}
              level="M"
              marginSize={2}
              title={`Entry QR code for booking ${reference}`}
            />
          </div>
          <div className="flex items-start gap-2 rounded-xl bg-soft px-4 py-3 text-sm">
            <QrCode className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0">
              <p className="font-semibold text-navy">Keep this code private</p>
              <p className="mt-0.5 text-muted-foreground">
                Anyone with this code could attempt entry. If the camera cannot read it, the guard
                can paste the code below.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Manual entry code
            </p>
            <div className="flex gap-2">
              <code className="min-w-0 flex-1 break-all rounded-xl border bg-muted/40 px-3 py-2 font-mono text-[11px] leading-relaxed">
                {token}
              </code>
              <Button
                type="button"
                size="icon"
                variant="outline"
                onClick={() => void copyToken()}
                aria-label="Copy entry code"
              >
                <Copy aria-hidden />
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

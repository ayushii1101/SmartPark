import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Loader2, ScanLine } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Camera-based QR scanner with a strict cleanup path. Detection is debounced by
 * token so a single QR code cannot fire repeatedly while it stays in frame.
 */
export function QrScanner({
  onDetected,
  disabled = false,
}: {
  onDetected: (token: string) => void;
  disabled?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const lastTokenRef = useRef<string | null>(null);
  const scanningRef = useRef(false);
  const jsQrRef = useRef<
    | ((
        data: Uint8ClampedArray,
        width: number,
        height: number,
        options?: {
          inversionAttempts?: "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst";
        },
      ) => { data: string } | null)
    | null
  >(null);

  const [starting, setStarting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import("jsqr").then(({ default: jsQR }) => {
      if (!cancelled) jsQrRef.current = jsQR;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const stop = useCallback(() => {
    scanningRef.current = false;
    setScanning(false);
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => stop, [stop]);

  const tick = useCallback(() => {
    if (!scanningRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) {
      frameRef.current = requestAnimationFrame(tick);
      return;
    }

    if (video.readyState >= video.HAVE_CURRENT_DATA && video.videoWidth > 0) {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;

      const context = canvas.getContext("2d", { willReadFrequently: true });
      const jsQR = jsQrRef.current;
      if (context && jsQR) {
        context.drawImage(video, 0, 0, width, height);
        const image = context.getImageData(0, 0, width, height);
        const result = jsQR(image.data, image.width, image.height, {
          inversionAttempts: "dontInvert",
        });
        const token = result?.data?.trim();
        if (token && token !== lastTokenRef.current) {
          lastTokenRef.current = token;
          onDetected(token);
        }
      }
    }

    frameRef.current = requestAnimationFrame(tick);
  }, [onDetected]);

  async function start() {
    if (starting || scanning) return;
    setError(null);
    setStarting(true);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("This browser does not support camera access. Use the manual code instead.");
      setStarting(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      lastTokenRef.current = null;
      scanningRef.current = true;
      setScanning(true);

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      frameRef.current = requestAnimationFrame(tick);
    } catch (caught) {
      const name = caught instanceof Error ? caught.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setError("Camera permission was denied. Allow camera access or use the manual code.");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setError("No usable camera was found. Use the manual code instead.");
      } else {
        setError("The camera could not be started. Use the manual code instead.");
      }
      stop();
    } finally {
      setStarting(false);
    }
  }

  function resetLastToken() {
    lastTokenRef.current = null;
  }

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl border bg-navy/95">
        <video
          ref={videoRef}
          className="aspect-[4/3] w-full object-cover"
          muted
          playsInline
          aria-label="Camera preview for QR scanning"
        />
        <canvas ref={canvasRef} className="hidden" aria-hidden />

        {!scanning && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-navy/80 px-6 text-center text-white">
            <ScanLine className="size-8 text-white/80" aria-hidden />
            <p className="text-sm font-medium">Point the camera at the customer's entry QR code.</p>
            <p className="text-xs text-white/60">
              Camera frames are processed only on this device.
            </p>
          </div>
        )}

        {scanning && (
          <span className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-primary shadow-[0_0_18px_rgba(15,118,110,0.9)]" />
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {!scanning ? (
          <Button type="button" onClick={() => void start()} disabled={disabled || starting}>
            {starting ? <Loader2 className="animate-spin" aria-hidden /> : <Camera aria-hidden />}
            {starting ? "Starting camera…" : "Start camera"}
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={stop}>
            <CameraOff aria-hidden /> Stop camera
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={resetLastToken} disabled={!scanning}>
          Scan another code
        </Button>
      </div>
    </div>
  );
}

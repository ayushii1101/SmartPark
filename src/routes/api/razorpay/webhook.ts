import { createFileRoute } from "@tanstack/react-router";
import crypto from "node:crypto";

export const Route = createFileRoute("/api/razorpay/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const secret = process.env["RAZORPAY_WEBHOOK_SECRET"];
          if (!secret) {
            return new Response("Webhook not configured", { status: 503 });
          }

          const signature = request.headers.get("x-razorpay-signature");
          if (!signature) return new Response("Missing signature", { status: 400 });

          const rawBody = await request.text();
          const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
          const sigBuf = Buffer.from(signature);
          const expBuf = Buffer.from(expected);
          if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
            return new Response("Invalid signature", { status: 400 });
          }

          let event: any;
          try {
            event = JSON.parse(rawBody);
          } catch {
            return new Response("Invalid JSON", { status: 400 });
          }

          const eventId = typeof event?.id === "string" ? event.id : null;
          const eventType = typeof event?.event === "string" ? event.event : null;
          if (!eventId || !eventType) return new Response("Invalid event", { status: 400 });

          const { processRazorpayWebhookEvent } = await import("@/lib/payments.server");
          const result = await processRazorpayWebhookEvent({ eventId, eventType, event, rawBody });
          if (result.status === "retryable") {
            return Response.json({ ok: false, result }, { status: 503, headers: { "Retry-After": "30" } });
          }
          return Response.json({ ok: true, result });
        } catch (error) {
          console.error("[razorpay-webhook] processing error");
          return new Response("Webhook processing failed", { status: 500 });
        }
      },
    },
  },
});


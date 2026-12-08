import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type CreatePaymentOrderResult = Awaited<
  ReturnType<typeof import("./payments.server").createOrReusePaymentOrder>
>;
export type BookingPaymentSnapshot = import("./payments.server").BookingPaymentSnapshot;

export const createPaymentOrderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const bookingId = (data as { bookingId?: string } | undefined)?.bookingId;
    if (!bookingId || typeof bookingId !== "string") throw new Error("Booking ID is required");
    const { createOrReusePaymentOrder } = await import("./payments.server");
    return createOrReusePaymentOrder(bookingId, context.userId);
  });

export const verifyPaymentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const input = (data ?? {}) as {
      bookingId?: string;
      razorpayOrderId?: string;
      razorpayPaymentId?: string;
      razorpaySignature?: string;
    };
    if (!input.bookingId || !input.razorpayOrderId || !input.razorpayPaymentId || !input.razorpaySignature) {
      throw new Error("Missing payment verification fields");
    }
    const { verifyAndConfirmPayment } = await import("./payments.server");
    return verifyAndConfirmPayment({
      bookingId: input.bookingId,
      userId: context.userId,
      razorpayOrderId: input.razorpayOrderId,
      razorpayPaymentId: input.razorpayPaymentId,
      razorpaySignature: input.razorpaySignature,
    });
  });

export const getPaymentStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const bookingId = (data as { bookingId?: string } | undefined)?.bookingId;
    if (!bookingId || typeof bookingId !== "string") throw new Error("Booking ID is required");
    const { getBookingPaymentStatus } = await import("./payments.server");
    return getBookingPaymentStatus(bookingId, context.userId);
  });

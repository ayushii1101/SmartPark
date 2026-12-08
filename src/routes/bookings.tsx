import { createFileRoute } from "@tanstack/react-router";
import { MyBookings } from "@/components/smartpark/MyBookings";

export const Route = createFileRoute("/bookings")({
  head: () => ({
    meta: [
      { title: "My Bookings — SmartPark" },
      { name: "description", content: "View and manage your SmartPark bookings." },
      { property: "og:title", content: "My Bookings — SmartPark" },
      { property: "og:description", content: "View and manage your SmartPark bookings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyBookings,
});

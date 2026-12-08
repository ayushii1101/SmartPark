import { createFileRoute } from "@tanstack/react-router";
import { GuardDashboard } from "@/components/smartpark/GuardDashboard";

export const Route = createFileRoute("/guard")({
  head: () => ({
    meta: [
      { title: "Guard verification — SmartPark" },
      {
        name: "description",
        content: "Scan customer booking QR codes and record parking entry and exit.",
      },
      { property: "og:title", content: "Guard verification — SmartPark" },
      {
        property: "og:description",
        content: "Verify SmartPark bookings and record vehicle movement.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GuardDashboard,
});

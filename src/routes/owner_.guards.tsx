import { createFileRoute } from "@tanstack/react-router";
import { OwnerGuards } from "@/components/smartpark/OwnerGuards";

export const Route = createFileRoute("/owner_/guards")({
  head: () => ({
    meta: [
      { title: "Guards — SmartPark" },
      {
        name: "description",
        content: "Invite and manage guards who verify customer bookings for your parking.",
      },
      { property: "og:title", content: "Guards — SmartPark" },
      { property: "og:description", content: "Invite and manage SmartPark guards." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OwnerGuards,
});

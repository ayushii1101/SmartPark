import { createFileRoute } from "@tanstack/react-router";
import { OwnerDashboard } from "@/components/smartpark/OwnerDashboard";

export const Route = createFileRoute("/owner")({
  head: () => ({
    meta: [
      { title: "Owner dashboard — SmartPark" },
      { name: "description", content: "Create and manage your SmartPark parking listings, spaces and photos." },
      { property: "og:title", content: "Owner dashboard — SmartPark" },
      { property: "og:description", content: "Manage your SmartPark parking listings and spaces." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OwnerDashboard,
});

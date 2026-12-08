import { createFileRoute } from "@tanstack/react-router";
import { UserDashboard } from "@/components/smartpark/UserDashboard";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — SmartPark" },
      { name: "description", content: "Your SmartPark dashboard." },
      { property: "og:title", content: "Dashboard — SmartPark" },
      { property: "og:description", content: "Your SmartPark dashboard." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UserDashboard,
});

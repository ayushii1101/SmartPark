import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "@/components/smartpark/ComingSoon";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Profile — SmartPark" },
      { name: "description", content: "Manage your SmartPark profile." },
      { property: "og:title", content: "Profile — SmartPark" },
      { property: "og:description", content: "Manage your SmartPark profile." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <ComingSoon title="Profile" />,
});

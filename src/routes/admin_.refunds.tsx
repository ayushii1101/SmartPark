import { createFileRoute } from "@tanstack/react-router";
import { AdminRefunds } from "@/components/smartpark/AdminRefunds";

export const Route = createFileRoute("/admin_/refunds")({
  head: () => ({
    meta: [
      { title: "Refund management — SmartPark" },
      {
        name: "description",
        content: "View, filter and reconcile SmartPark booking refunds.",
      },
      { property: "og:title", content: "Refund management — SmartPark" },
      {
        property: "og:description",
        content: "View and reconcile SmartPark booking refunds.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminRefunds,
});

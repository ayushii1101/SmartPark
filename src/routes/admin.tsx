import { createFileRoute } from "@tanstack/react-router";
import { AdminFeedback } from "@/components/smartpark/AdminFeedback";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Feedback management — SmartPark" },
      {
        name: "description",
        content: "Review, filter and respond to SmartPark user feedback.",
      },
      { property: "og:title", content: "Feedback management — SmartPark" },
      { property: "og:description", content: "Review and respond to SmartPark user feedback." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminFeedback,
});

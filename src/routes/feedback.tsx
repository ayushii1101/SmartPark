import { createFileRoute } from "@tanstack/react-router";
import { FeedbackPage } from "@/components/smartpark/FeedbackPage";

export const Route = createFileRoute("/feedback")({
  head: () => ({
    meta: [
      { title: "Feedback — SmartPark" },
      {
        name: "description",
        content: "Share feedback about SmartPark and follow the status of your submissions.",
      },
      { property: "og:title", content: "Feedback — SmartPark" },
      { property: "og:description", content: "Tell us what's working and what could be better." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FeedbackPage,
});

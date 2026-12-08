import { createFileRoute } from "@tanstack/react-router";
import { OwnerActivity } from "@/components/smartpark/OwnerActivity";

export const Route = createFileRoute("/owner_/activity")({
  head: () => ({
    meta: [
      { title: "Parking activity — SmartPark" },
      {
        name: "description",
        content: "Entry and exit records for vehicles using your SmartPark parking listings.",
      },
      { property: "og:title", content: "Parking activity — SmartPark" },
      {
        property: "og:description",
        content: "Track entries, exits and currently parked vehicles.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: OwnerActivity,
});

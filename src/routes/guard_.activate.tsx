import { createFileRoute } from "@tanstack/react-router";
import { GuardActivatePage } from "@/components/smartpark/GuardActivatePage";

type Search = { token?: string | undefined };

export const Route = createFileRoute("/guard_/activate")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    token: typeof s["token"] === "string" ? s["token"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Activate guard access — SmartPark" },
      {
        name: "description",
        content: "Activate the guard access an owner invited you to.",
      },
      { property: "og:title", content: "Activate guard access — SmartPark" },
      { property: "og:description", content: "Set up your SmartPark guard account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GuardActivateRoute,
});

function GuardActivateRoute() {
  const { token } = Route.useSearch();
  return <GuardActivatePage token={token ?? ""} />;
}

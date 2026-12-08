import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("matches the booking route for a listing id", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/book/22222222-2222-4222-8222-222222222222");

    expect(matches.at(-1)?.routeId).toBe("/book/$id");
  });

  it("matches the owner dashboard", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/owner");

    expect(matches.at(-1)?.routeId).toBe("/owner");
  });

  it("matches the owner create-listing route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/owner/listings/new");

    expect(matches.at(-1)?.routeId).toBe("/owner_/listings/new");
  });

  it("matches the owner listing management route for a listing id", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/owner/listings/22222222-2222-4222-8222-222222222222");

    expect(matches.at(-1)?.routeId).toBe("/owner_/listings/$id");
  });

  it("matches the guard dashboard", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes("/guard").at(-1)?.routeId).toBe("/guard");
  });

  it("matches the guard activation route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes("/guard/activate").at(-1)?.routeId).toBe("/guard_/activate");
  });

  it("matches the owner activity route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes("/owner/activity").at(-1)?.routeId).toBe("/owner_/activity");
  });

  it("matches the owner guards route", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes("/owner/guards").at(-1)?.routeId).toBe("/owner_/guards");
  });
});

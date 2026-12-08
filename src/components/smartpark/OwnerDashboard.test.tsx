import { fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppRole, Listing, Space } from "@/lib/types";

const listingsState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const spacesState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const setListingStatusMock = vi.hoisted(() => vi.fn());

const authState = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  loading: false,
  roles: [] as AppRole[],
  hasRole: ((_role: AppRole) => false) as (role: AppRole) => boolean,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}));

vi.mock("@/lib/owner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/owner")>();
  return { ...actual, setListingStatus: setListingStatusMock };
});

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQuery: (options: { queryKey: unknown[] }) =>
      options.queryKey[0] === "owner-listings" ? listingsState.current : spacesState.current,
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  };
});

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  params?: { id: string };
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, params, children, ...rest }: LinkProps) => (
    <a href={to.replace("$id", params?.id ?? "")} {...rest}>
      {children}
    </a>
  ),
}));

import { OwnerError } from "@/lib/owner";
import { OwnerDashboard, OwnerDashboardContent } from "./OwnerDashboard";

const userId = "11111111-1111-4111-8111-111111111111";
const listingId = "22222222-2222-4222-8222-222222222222";

const listing: Listing = {
  id: listingId,
  owner_id: userId,
  title: "Marine Drive Parking",
  description: "Covered parking",
  address: "Marine Drive",
  city: "Mumbai",
  latitude: 19.076,
  longitude: 72.8777,
  vehicle_type: "CAR",
  price: 50,
  price_unit: "HOUR",
  capacity: 2,
  amenities: ["CCTV"],
  images: [],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

const spaces: Space[] = [
  {
    id: "33333333-3333-4333-8333-333333333333",
    listing_id: listingId,
    space_number: "A1",
    status: "ACTIVE",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    listing_id: listingId,
    space_number: "A2",
    status: "ACTIVE",
  },
];

function success(data: unknown) {
  return {
    data,
    isPending: false,
    isError: false,
    isSuccess: true,
    error: null,
    refetch: vi.fn(),
  };
}

function pending() {
  return {
    data: undefined,
    isPending: true,
    isError: false,
    isSuccess: false,
    error: null,
    refetch: vi.fn(),
  };
}

function failure(message: string) {
  return {
    data: undefined,
    isPending: false,
    isError: true,
    isSuccess: false,
    error: new Error(message),
    refetch: vi.fn(),
  };
}

function signInOwner() {
  authState.user = { id: userId, email: "owner@example.com" };
  authState.loading = false;
  authState.roles = ["owner"];
  authState.hasRole = (role: AppRole) => authState.roles.includes(role);
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.user = null;
  authState.loading = false;
  authState.roles = [];
  authState.hasRole = (role: AppRole) => authState.roles.includes(role);
  listingsState.current = pending();
  spacesState.current = success([]);
});

describe("OwnerDashboard access states", () => {
  it("waits for the session before showing owner data", () => {
    authState.loading = true;
    render(<OwnerDashboard />);

    expect(screen.getByText("Checking your session…")).toBeInTheDocument();
  });

  it("asks signed-out visitors to log in", () => {
    render(<OwnerDashboard />);

    expect(screen.getByText("Log in to manage your parking")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /log in to continue/i })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("blocks signed-in users without the owner role", () => {
    authState.user = { id: userId, email: "customer@example.com" };
    authState.roles = [];
    render(<OwnerDashboard />);

    expect(screen.getByText("Owner access required")).toBeInTheDocument();
  });
});

describe("OwnerDashboard content states", () => {
  it("shows a loading state while listings are fetched", () => {
    render(<OwnerDashboardContent userId={userId} />);

    expect(screen.getByText("Loading your listings…")).toBeInTheDocument();
  });

  it("shows a real query error with a retry action", () => {
    listingsState.current = failure("database unavailable");
    render(<OwnerDashboardContent userId={userId} />);

    expect(screen.getByText("Couldn't load your listings")).toBeInTheDocument();
    expect(screen.getByText("database unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("shows an empty state and a create action when the owner has no listings", () => {
    listingsState.current = success([]);
    spacesState.current = success([]);
    render(<OwnerDashboardContent userId={userId} />);

    expect(screen.getByText("No listings yet")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /create/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /create your first listing/i })).toHaveAttribute(
      "href",
      "/owner/listings/new",
    );
  });

  it("renders real listing fields, status, capacity and management links", () => {
    signInOwner();
    listingsState.current = success([listing]);
    spacesState.current = success(spaces);
    render(<OwnerDashboardContent userId={userId} />);

    expect(screen.getByText("Marine Drive Parking")).toBeInTheDocument();
    expect(screen.getAllByText("Published").length).toBeGreaterThan(0);
    expect(screen.getByText("Marine Drive, Mumbai")).toBeInTheDocument();
    expect(screen.getByText(/₹\s?50/)).toBeInTheDocument();
    expect(screen.getByText("2 of 2 spaces")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /manage spaces/i })).toHaveAttribute(
      "href",
      `/owner/listings/${listingId}`,
    );
    expect(screen.getByRole("link", { name: /edit listing/i })).toHaveAttribute(
      "href",
      `/owner/listings/${listingId}`,
    );
    expect(screen.getByRole("link", { name: /view listing/i })).toHaveAttribute(
      "href",
      `/parking/${listingId}`,
    );
    expect(screen.getByRole("button", { name: /deactivate listing/i })).toBeInTheDocument();
  });

  it("keeps listings usable when spaces fail to load", () => {
    listingsState.current = success([listing]);
    spacesState.current = failure("spaces unavailable");
    render(<OwnerDashboardContent userId={userId} />);

    expect(screen.getByText("Marine Drive Parking")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/parking spaces couldn't be loaded/i);
  });

  it("surfaces a rejected status change without hiding the listing", async () => {
    signInOwner();
    listingsState.current = success([listing]);
    spacesState.current = success(spaces);
    setListingStatusMock.mockRejectedValue(
      new OwnerError("Only an administrator can approve or reject listings."),
    );
    render(<OwnerDashboardContent userId={userId} />);

    fireEvent.click(screen.getByRole("button", { name: /deactivate listing/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't be published/i);
    expect(setListingStatusMock).toHaveBeenCalledWith({
      ownerId: userId,
      listingId,
      status: "INACTIVE",
    });
    expect(screen.getByText("Marine Drive Parking")).toBeInTheDocument();
  });
});

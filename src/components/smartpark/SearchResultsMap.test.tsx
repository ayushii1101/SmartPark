import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Listing } from "@/lib/types";

const mapsMock = vi.hoisted(() => ({
  configured: true,
  load: vi.fn(),
}));

vi.mock("@/lib/google-maps", () => ({
  isGoogleMapsConfigured: () => mapsMock.configured,
  loadGoogleMaps: mapsMock.load,
}));

import { SearchResultsMap } from "./SearchResultsMap";
import { SearchViewToggle } from "./SearchViewToggle";
import {
  FakeInfoWindow,
  FakeMarker,
  createFakeGoogleMaps,
  listenerFor,
  resetFakeGoogleMaps,
} from "@/test/fake-google-maps";

const baseListing: Listing = {
  id: "11111111-1111-4111-8111-111111111111",
  owner_id: "22222222-2222-4222-8222-222222222222",
  title: "Marine Drive Parking",
  description: "Covered parking",
  address: "Marine Drive",
  city: "Mumbai",
  latitude: 19.076,
  longitude: 72.8777,
  vehicle_type: "CAR",
  price: 50,
  price_unit: "HOUR",
  capacity: 10,
  amenities: ["CCTV"],
  images: [],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

const secondListing: Listing = {
  ...baseListing,
  id: "33333333-3333-4333-8333-333333333333",
  title: "Bandra Lot",
  latitude: 19.06,
  longitude: 72.84,
  price: 120,
  price_unit: "DAY",
};

beforeEach(() => {
  vi.clearAllMocks();
  resetFakeGoogleMaps();
  mapsMock.configured = true;
  mapsMock.load.mockResolvedValue(createFakeGoogleMaps());
});

describe("customer search results map", () => {
  it("only creates markers for listings with valid coordinates", async () => {
    const missing = {
      ...baseListing,
      id: "44444444-4444-4444-8444-444444444444",
      title: "No coordinates",
      latitude: null,
      longitude: null,
    };

    render(<SearchResultsMap listings={[baseListing, missing, secondListing]} />);

    expect(await screen.findByRole("region", { name: "Search results map" })).toBeInTheDocument();
    await waitFor(() => expect(FakeMarker.instances).toHaveLength(2));
    expect(screen.getByText(/Showing 2 of 3 results on this page/i)).toBeInTheDocument();
    expect(FakeMarker.instances.map((marker) => marker.position)).toEqual([
      { lat: 19.076, lng: 72.8777 },
      { lat: 19.06, lng: 72.84 },
    ]);
  });

  it("shows title, price and a details link when a marker is selected", async () => {
    render(<SearchResultsMap listings={[baseListing]} />);

    await screen.findByRole("region", { name: "Search results map" });
    await waitFor(() => expect(FakeMarker.instances).toHaveLength(1));

    const marker = FakeMarker.instances[0];
    if (!marker) throw new Error("Marker was not created");
    listenerFor(marker, "click").handler();

    const infoWindow = FakeInfoWindow.instances[0];
    if (!infoWindow || !(infoWindow.content instanceof HTMLElement)) {
      throw new Error("Info window content was not created");
    }

    expect(infoWindow.content.textContent).toContain("Marine Drive Parking");
    expect(infoWindow.content.textContent).toContain("₹50");
    const details = infoWindow.content.querySelector("a");
    expect(details?.textContent).toBe("View details");
    expect(details?.getAttribute("href")).toBe(`/parking/${baseListing.id}`);
  });

  it("shows a graceful fallback when no result on the page has coordinates", async () => {
    render(
      <SearchResultsMap
        listings={[
          { ...baseListing, latitude: null, longitude: null },
          { ...secondListing, latitude: null, longitude: null },
        ]}
      />,
    );

    expect(await screen.findByText("No map locations on this page")).toBeInTheDocument();
    expect(screen.getByText(/switch to list view/i)).toBeInTheDocument();
  });

  it("explains when the API key is missing", () => {
    mapsMock.configured = false;

    render(<SearchResultsMap listings={[baseListing]} />);

    expect(screen.getByText("Map view unavailable")).toBeInTheDocument();
    expect(screen.getByText(/Google Maps is not configured/i)).toBeInTheDocument();
  });

  it("shows a retryable fallback when the Maps API fails", async () => {
    mapsMock.load.mockRejectedValue(new Error("Google Maps could not be loaded."));

    render(<SearchResultsMap listings={[baseListing]} />);

    expect(await screen.findByText("Map couldn't load")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });
});

describe("search map/list toggle", () => {
  it("reports list or map selection without changing the current view itself", () => {
    const onChange = vi.fn();
    const { rerender } = render(<SearchViewToggle value="list" onChange={onChange} />);

    expect(screen.getByRole("button", { name: /^list$/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^map$/i })).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: /^map$/i }));
    expect(onChange).toHaveBeenCalledWith("map");

    rerender(<SearchViewToggle value="map" onChange={onChange} />);
    expect(screen.getByRole("button", { name: /^map$/i })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: /^list$/i }));
    expect(onChange).toHaveBeenLastCalledWith("list");
  });
});

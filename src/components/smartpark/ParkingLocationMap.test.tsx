import { render, screen, waitFor } from "@testing-library/react";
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

import { ParkingLocationMap } from "./ParkingLocationMap";
import { FakeMarker, createFakeGoogleMaps, resetFakeGoogleMaps } from "@/test/fake-google-maps";

const listing: Listing = {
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

beforeEach(() => {
  vi.clearAllMocks();
  resetFakeGoogleMaps();
  mapsMock.configured = true;
  mapsMock.load.mockResolvedValue(createFakeGoogleMaps());
});

describe("parking details map", () => {
  it("shows a fallback and no directions link when coordinates are missing", () => {
    render(<ParkingLocationMap listing={{ ...listing, latitude: null, longitude: null }} />);

    expect(screen.getByText("Map location not provided")).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Parking listing location map" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /open in google maps/i })).not.toBeInTheDocument();
  });

  it("displays the saved location and a Google Maps directions link", async () => {
    render(<ParkingLocationMap listing={listing} />);

    expect(
      await screen.findByRole("region", { name: "Parking listing location map" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(FakeMarker.instances).toHaveLength(1));
    expect(FakeMarker.instances[0]?.position).toEqual({ lat: 19.076, lng: 72.8777 });

    const directions = screen.getByRole("link", { name: /open in google maps/i });
    expect(directions).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&destination=19.076,72.8777&travelmode=driving",
    );
    expect(directions).toHaveAttribute("target", "_blank");
  });

  it("keeps the directions link available when the API key is missing", () => {
    mapsMock.configured = false;

    render(<ParkingLocationMap listing={listing} />);

    expect(screen.getByText("Map unavailable")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open in google maps/i })).toBeInTheDocument();
  });

  it("shows a fallback with a retry when the map fails to load", async () => {
    mapsMock.load.mockRejectedValue(new Error("Google Maps could not be loaded."));

    render(<ParkingLocationMap listing={listing} />);

    expect(await screen.findByText("Map couldn't load")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open in google maps/i })).toBeInTheDocument();
  });
});

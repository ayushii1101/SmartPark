import { describe, expect, it } from "vitest";
import type { Listing } from "@/lib/types";
import {
  coordinatesFromInputs,
  directionsUrl,
  formatCoordinate,
  listingCoordinates,
  listingsWithCoordinates,
  toCoordinate,
} from "./coordinates";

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

describe("coordinate parsing", () => {
  it("accepts valid numbers and numeric strings", () => {
    expect(toCoordinate("19.076", "latitude")).toBe(19.076);
    expect(toCoordinate(-33.8688, "latitude")).toBe(-33.8688);
    expect(toCoordinate("72.8777", "longitude")).toBe(72.8777);
    expect(toCoordinate("0", "longitude")).toBe(0);
  });

  it("treats blank coordinates as optional rather than invalid", () => {
    expect(toCoordinate("", "latitude")).toBeNull();
    expect(toCoordinate("   ", "longitude")).toBeNull();
    expect(coordinatesFromInputs("", "")).toBeNull();
  });

  it("rejects malformed and out-of-range values", () => {
    expect(toCoordinate("not-a-number", "latitude")).toBeNull();
    expect(toCoordinate("90.1", "latitude")).toBeNull();
    expect(toCoordinate("-90.1", "latitude")).toBeNull();
    expect(toCoordinate("180.1", "longitude")).toBeNull();
    expect(coordinatesFromInputs("19.076", "")).toBeNull();
    expect(coordinatesFromInputs("91", "72.8")).toBeNull();
  });

  it("requires both sides before a listing can be mapped", () => {
    expect(listingCoordinates(baseListing)).toEqual({ lat: 19.076, lng: 72.8777 });
    expect(listingCoordinates({ ...baseListing, latitude: null })).toBeNull();
    expect(listingCoordinates({ ...baseListing, longitude: null })).toBeNull();
    expect(listingCoordinates({ ...baseListing, longitude: 200 })).toBeNull();
  });
});

describe("listing marker filtering", () => {
  it("keeps every list result but only returns valid listings as map pins", () => {
    const missing = { ...baseListing, id: "missing", latitude: null, longitude: null };
    const invalid = { ...baseListing, id: "invalid", latitude: 100, longitude: 72.8 };
    const listings = [baseListing, missing, invalid];

    const pins = listingsWithCoordinates(listings);

    expect(listings).toHaveLength(3);
    expect(pins).toHaveLength(1);
    expect(pins[0]).toEqual({
      listing: baseListing,
      position: { lat: 19.076, lng: 72.8777 },
    });
  });
});

describe("map display helpers", () => {
  it("trims coordinate strings without losing precision", () => {
    expect(formatCoordinate(19.1)).toBe("19.1");
    expect(formatCoordinate(72.8777004)).toBe("72.8777");
    expect(formatCoordinate(-0)).toBe("0");
  });

  it("creates a Google Maps directions link with the saved destination", () => {
    expect(directionsUrl({ lat: 19.076, lng: 72.8777 })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=19.076,72.8777&travelmode=driving",
    );
  });
});

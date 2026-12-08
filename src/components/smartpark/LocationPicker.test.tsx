import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mapsMock = vi.hoisted(() => ({
  configured: true,
  load: vi.fn(),
}));

vi.mock("@/lib/google-maps", () => ({
  isGoogleMapsConfigured: () => mapsMock.configured,
  loadGoogleMaps: mapsMock.load,
}));

import { LocationPicker } from "./LocationPicker";
import { LOCATION_MAP_ZOOM } from "@/lib/coordinates";
import {
  FakeMap,
  FakeMarker,
  createFakeGoogleMaps,
  listenerFor,
  resetFakeGoogleMaps,
} from "@/test/fake-google-maps";

type PositionCallback = (position: GeolocationPosition) => void;
type PositionErrorCallback = (error: GeolocationPositionError) => void;

function makePosition(latitude: number, longitude: number): GeolocationPosition {
  return {
    coords: { latitude, longitude, accuracy: 5 },
    timestamp: Date.now(),
  } as GeolocationPosition;
}

function stubGeolocation() {
  let onSuccess: PositionCallback | undefined;
  let onError: PositionErrorCallback | undefined;

  const getCurrentPosition = vi.fn((success: PositionCallback, error: PositionErrorCallback) => {
    onSuccess = success;
    onError = error;
  });

  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });

  return {
    getCurrentPosition,
    succeed: (position: GeolocationPosition) => onSuccess?.(position),
    fail: (error: GeolocationPositionError) => onError?.(error),
  };
}

const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
const originalSecureContext = Object.getOwnPropertyDescriptor(window, "isSecureContext");

beforeEach(() => {
  vi.clearAllMocks();
  resetFakeGoogleMaps();
  mapsMock.configured = true;
  mapsMock.load.mockResolvedValue(createFakeGoogleMaps());
});

afterEach(() => {
  if (originalGeolocation) {
    Object.defineProperty(navigator, "geolocation", originalGeolocation);
  } else {
    delete (navigator as unknown as Record<string, unknown>)["geolocation"];
  }

  if (originalSecureContext) {
    Object.defineProperty(window, "isSecureContext", originalSecureContext);
  } else {
    delete (window as unknown as Record<string, unknown>)["isSecureContext"];
  }
});

describe("owner location picker", () => {
  it("explains that the map and search need a configured API key", () => {
    mapsMock.configured = false;

    render(<LocationPicker latitude="" longitude="" onChange={vi.fn()} />);

    expect(screen.getByText("Location picker unavailable")).toBeInTheDocument();
    expect(screen.getByText(/VITE_GOOGLE_MAPS_API_KEY/)).toBeInTheDocument();
    expect(mapsMock.load).not.toHaveBeenCalled();
  });

  it("shows a graceful fallback when the Maps script fails to load", async () => {
    mapsMock.load.mockRejectedValue(new Error("Google Maps could not be loaded."));

    render(<LocationPicker latitude="" longitude="" onChange={vi.fn()} />);

    expect(await screen.findByText("Map couldn't load")).toBeInTheDocument();
    expect(screen.getByText(/Google Maps could not be loaded/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Search for a location")).toBeInTheDocument();
  });

  it("selects a Places autocomplete result and returns its coordinates", async () => {
    const fetchAutocompleteSuggestions = vi.fn().mockResolvedValue({
      suggestions: [
        {
          placePrediction: {
            placeId: "place-1",
            mainText: { text: "Marina Bay" },
            secondaryText: { text: "Mumbai" },
            toPlace: () => ({
              formattedAddress: "Marina Bay, Mumbai",
              location: { lat: () => 19.1, lng: () => 72.8 },
              fetchFields: async () => {},
            }),
          },
        },
      ],
    });
    mapsMock.load.mockResolvedValue(createFakeGoogleMaps({ fetchAutocompleteSuggestions }));
    const onChange = vi.fn();

    render(<LocationPicker latitude="" longitude="" onChange={onChange} />);

    await screen.findByRole("region", { name: "Listing location map" });
    fireEvent.change(screen.getByLabelText("Search for a location"), {
      target: { value: "Marina" },
    });

    fireEvent.click(await screen.findByRole("button", { name: /Marina Bay/ }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("19.1", "72.8"));
    expect(fetchAutocompleteSuggestions).toHaveBeenCalledWith(
      expect.objectContaining({ input: "Marina" }),
    );
  });

  it("returns updated coordinates when the draggable marker moves", async () => {
    const onChange = vi.fn();

    render(<LocationPicker latitude="19.076" longitude="72.8777" onChange={onChange} />);

    await screen.findByRole("region", { name: "Listing location map" });
    await waitFor(() => expect(FakeMarker.instances).toHaveLength(1));

    const marker = FakeMarker.instances[0];
    if (!marker) throw new Error("Marker was not created");
    marker.position = { lat: 20.5, lng: 73.25 };
    listenerFor(marker, "dragend").handler();

    expect(onChange).toHaveBeenCalledWith("20.5", "73.25");
  });

  it("lets the owner click the map to place the marker", async () => {
    const onChange = vi.fn();

    render(<LocationPicker latitude="" longitude="" onChange={onChange} />);

    await screen.findByRole("region", { name: "Listing location map" });
    await waitFor(() => expect(FakeMap.instances).toHaveLength(1));

    const map = FakeMap.instances[0];
    if (!map) throw new Error("Map was not created");
    listenerFor(map, "click").handler({
      latLng: { lat: () => 18.52, lng: () => 73.85 },
    });

    expect(onChange).toHaveBeenCalledWith("18.52", "73.85");
  });

  it("keeps manual coordinate edits in sync with the marker position", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<LocationPicker latitude="" longitude="" onChange={onChange} />);

    await screen.findByRole("region", { name: "Listing location map" });
    expect(FakeMarker.instances).toHaveLength(0);

    rerender(<LocationPicker latitude="12.34" longitude="56.78" onChange={onChange} />);

    await waitFor(() => expect(FakeMarker.instances).toHaveLength(1));
    expect(FakeMarker.instances[0]?.position).toEqual({ lat: 12.34, lng: 56.78 });
  });
});

describe("owner location picker current location", () => {
  it("requests location only on click, then centers the map and moves the marker", async () => {
    const onChange = vi.fn();
    const geo = stubGeolocation();

    render(<LocationPicker latitude="19.076" longitude="72.8777" onChange={onChange} />);

    await screen.findByRole("region", { name: "Listing location map" });
    await waitFor(() => expect(FakeMarker.instances).toHaveLength(1));
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Use current location" }));

    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    const button = screen.getByRole("button", { name: "Use current location" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText(/getting your current location/i)).toBeInTheDocument();

    act(() => geo.succeed(makePosition(19.2, 72.9)));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("19.2", "72.9"));
    expect(FakeMap.instances[0]?.center).toEqual({ lat: 19.2, lng: 72.9 });
    expect(FakeMap.instances[0]?.zoom).toBe(LOCATION_MAP_ZOOM);
    expect(FakeMarker.instances[0]?.position).toEqual({ lat: 19.2, lng: 72.9 });
    expect(screen.getByText(/current location applied/i)).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it("shows a helpful message when location permission is denied", async () => {
    const onChange = vi.fn();
    const geo = stubGeolocation();

    render(<LocationPicker latitude="" longitude="" onChange={onChange} />);
    await screen.findByRole("region", { name: "Listing location map" });

    fireEvent.click(screen.getByRole("button", { name: "Use current location" }));
    act(() =>
      geo.fail({
        code: 1,
        message: "User denied Geolocation",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/location permission was denied/i);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByText(/current location applied/i)).not.toBeInTheDocument();
  });

  it.each([
    [2, /current location is unavailable/i],
    [3, /timed out/i],
  ])("explains geolocation error %i", async (code, message) => {
    const geo = stubGeolocation();

    render(<LocationPicker latitude="" longitude="" onChange={vi.fn()} />);
    await screen.findByRole("region", { name: "Listing location map" });

    fireEvent.click(screen.getByRole("button", { name: "Use current location" }));
    act(() =>
      geo.fail({
        code,
        message: "Location error",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("reports invalid coordinates without claiming the location was found", async () => {
    const onChange = vi.fn();
    const geo = stubGeolocation();

    render(<LocationPicker latitude="" longitude="" onChange={onChange} />);
    await screen.findByRole("region", { name: "Listing location map" });

    fireEvent.click(screen.getByRole("button", { name: "Use current location" }));
    act(() => geo.succeed(makePosition(Number.NaN, 72.9)));

    expect(await screen.findByRole("alert")).toHaveTextContent(/invalid location/i);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("explains when the browser has no geolocation support", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: undefined,
    });

    render(<LocationPicker latitude="" longitude="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Use current location" }));

    expect(screen.getByRole("alert")).toHaveTextContent(/doesn't support location access/i);
  });

  it("explains insecure contexts before requesting location", async () => {
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: false,
    });
    const geo = stubGeolocation();

    render(<LocationPicker latitude="" longitude="" onChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Use current location" }));

    expect(screen.getByRole("alert")).toHaveTextContent(/secure \(HTTPS\) connection/i);
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
  });
});

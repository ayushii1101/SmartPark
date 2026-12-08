import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GOOGLE_MAPS_CALLBACK_NAME,
  GOOGLE_MAPS_LOAD_TIMEOUT_MS,
  GOOGLE_MAPS_SCRIPT_ID,
  getGoogleMapsApiKey,
  isGoogleMapsConfigured,
  loadGoogleMaps,
  resetGoogleMapsLoaderForTests,
  type GoogleMapsNamespace,
} from "./google-maps";

type TestWindow = Window & Record<string, unknown>;

const testWindow = () => window as unknown as TestWindow;

function fakeNamespace(): GoogleMapsNamespace {
  return {
    maps: {
      Map: class {},
      Marker: class {},
      InfoWindow: class {},
      LatLngBounds: class {},
      places: {
        AutocompleteSuggestion: {
          fetchAutocompleteSuggestions: async () => ({ suggestions: [] }),
        },
      },
    },
  } as unknown as GoogleMapsNamespace;
}

function currentScript(): HTMLScriptElement {
  const script = document.getElementById(GOOGLE_MAPS_SCRIPT_ID);
  if (!(script instanceof HTMLScriptElement)) throw new Error("Google Maps script was not added");
  return script;
}

beforeEach(() => {
  resetGoogleMapsLoaderForTests();
  delete testWindow().google;
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.useRealTimers();
  resetGoogleMapsLoaderForTests();
  delete testWindow().google;
  vi.unstubAllEnvs();
});

describe("Google Maps configuration", () => {
  it("reads a trimmed key from the Vite environment", () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "  test-key  ");

    expect(getGoogleMapsApiKey()).toBe("test-key");
    expect(isGoogleMapsConfigured()).toBe(true);
  });

  it("treats a missing or blank key as unconfigured", () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "   ");

    expect(getGoogleMapsApiKey()).toBeUndefined();
    expect(isGoogleMapsConfigured()).toBe(false);
  });

  it("fails fast without adding a script when the key is missing", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "");

    await expect(loadGoogleMaps()).rejects.toMatchObject({ code: "MISSING_KEY" });
    expect(document.getElementById(GOOGLE_MAPS_SCRIPT_ID)).toBeNull();
  });
});

describe("Google Maps script loading", () => {
  it("loads the Maps JavaScript API with Places support and resolves once ready", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-key");

    const loading = loadGoogleMaps();
    const script = currentScript();

    expect(script.src).toContain("key=test-key");
    expect(script.src).toContain("libraries=places");
    expect(script.src).toContain("loading=async");
    expect(script.src).toContain(`callback=${GOOGLE_MAPS_CALLBACK_NAME}`);
    expect(script.async).toBe(true);
    expect(script.defer).toBe(true);

    const namespace = fakeNamespace();
    testWindow().google = namespace;
    const callback = testWindow()[GOOGLE_MAPS_CALLBACK_NAME];
    if (typeof callback !== "function") throw new Error("Maps callback was not registered");
    callback();

    await expect(loading).resolves.toBe(namespace);
  });

  it("surfaces a script failure and removes the failed script", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-key");

    const loading = loadGoogleMaps();
    const assertion = expect(loading).rejects.toMatchObject({ code: "LOAD_FAILED" });
    const script = currentScript();
    script.dispatchEvent(new Event("error"));

    await assertion;
    expect(document.getElementById(GOOGLE_MAPS_SCRIPT_ID)).toBeNull();
  });

  it("times out instead of waiting forever for the callback", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-key");

    const loading = loadGoogleMaps();
    const assertion = expect(loading).rejects.toMatchObject({ code: "TIMEOUT" });
    vi.advanceTimersByTime(GOOGLE_MAPS_LOAD_TIMEOUT_MS + 1);

    await assertion;
    expect(document.getElementById(GOOGLE_MAPS_SCRIPT_ID)).toBeNull();
  });

  it("rejects a callback that does not expose google.maps", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-key");

    const loading = loadGoogleMaps();
    const assertion = expect(loading).rejects.toMatchObject({ code: "LOAD_FAILED" });
    const callback = testWindow()[GOOGLE_MAPS_CALLBACK_NAME];
    if (typeof callback !== "function") throw new Error("Maps callback was not registered");
    callback();

    await assertion;
  });
});

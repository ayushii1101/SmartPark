/**
 * Minimal client-side wrapper around the Google Maps JavaScript API and the
 * Places API (New). The project deliberately avoids extra dependencies, so the
 * script is loaded on demand and only the small surface we use is typed here.
 */

export const GOOGLE_MAPS_SCRIPT_ID = "smartpark-google-maps-script";
export const GOOGLE_MAPS_CALLBACK_NAME = "__smartparkGoogleMapsReady";
export const GOOGLE_MAPS_LOAD_TIMEOUT_MS = 10_000;

export type LatLngLiteral = { lat: number; lng: number };

export type GoogleMapsListener = { remove: () => void };

export type GoogleLatLng = {
  lat: () => number;
  lng: () => number;
};

export type GoogleMapMouseEvent = {
  latLng?: GoogleLatLng | null;
};

export type GoogleMapInstance = {
  setCenter: (position: LatLngLiteral) => void;
  setZoom: (zoom: number) => void;
  panTo: (position: LatLngLiteral) => void;
  fitBounds: (bounds: GoogleLatLngBoundsInstance) => void;
  addListener: (
    event: string,
    handler: (event?: GoogleMapMouseEvent) => void,
  ) => GoogleMapsListener;
};

export type GoogleMarkerInstance = {
  setPosition: (position: LatLngLiteral) => void;
  getPosition: () => GoogleLatLng | null | undefined;
  setMap: (map: GoogleMapInstance | null) => void;
  addListener: (event: string, handler: () => void) => GoogleMapsListener;
};

export type GoogleInfoWindowInstance = {
  setContent: (content: string | HTMLElement) => void;
  open: (options: { map: GoogleMapInstance; anchor?: GoogleMarkerInstance }) => void;
  close: () => void;
};

export type GoogleLatLngBoundsInstance = {
  extend: (position: LatLngLiteral) => void;
};

export type GooglePlaceAddressComponent = {
  longText?: string | null;
  shortText?: string | null;
  types: string[];
};

export type GooglePlace = {
  formattedAddress?: string | null;
  location?: GoogleLatLng | null;
  addressComponents?: GooglePlaceAddressComponent[] | null;
  fetchFields: (options: { fields: string[] }) => Promise<void>;
};

export type GooglePlacePrediction = {
  placeId?: string;
  text?: { text?: string } | string;
  mainText?: { text?: string };
  secondaryText?: { text?: string };
  toPlace: () => GooglePlace;
};

export type GoogleAutocompleteSuggestion = {
  placePrediction?: GooglePlacePrediction | null;
};

export type GoogleAutocompleteSuggestionRequest = {
  input: string;
  includedRegionCodes?: string[];
  includedPrimaryTypes?: string[];
  sessionToken?: unknown;
};

export type GooglePlacesLibrary = {
  AutocompleteSuggestion?: {
    fetchAutocompleteSuggestions: (
      request: GoogleAutocompleteSuggestionRequest,
    ) => Promise<{ suggestions?: GoogleAutocompleteSuggestion[] | null }>;
  };
  AutocompleteSessionToken?: new () => unknown;
};

export type GoogleMapsNamespace = {
  maps: {
    Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMapInstance;
    Marker: new (options: Record<string, unknown>) => GoogleMarkerInstance;
    InfoWindow: new (options?: Record<string, unknown>) => GoogleInfoWindowInstance;
    LatLngBounds: new () => GoogleLatLngBoundsInstance;
    places?: GooglePlacesLibrary;
    importLibrary?: (libraryName: string) => Promise<unknown>;
  };
};

declare global {
  interface Window {
    google?: GoogleMapsNamespace;
  }
}

export type GoogleMapsErrorCode = "MISSING_KEY" | "NO_BROWSER" | "LOAD_FAILED" | "TIMEOUT";

export class GoogleMapsError extends Error {
  readonly code: GoogleMapsErrorCode;

  constructor(message: string, code: GoogleMapsErrorCode) {
    super(message);
    this.name = "GoogleMapsError";
    this.code = code;
  }
}

/** Trimmed API key from the Vite environment, or undefined when it is not configured. */
export function getGoogleMapsApiKey(): string | undefined {
  const key = import.meta.env["VITE_GOOGLE_MAPS_API_KEY"];
  return typeof key === "string" && key.trim() ? key.trim() : undefined;
}

export function isGoogleMapsConfigured(): boolean {
  return getGoogleMapsApiKey() !== undefined;
}

let loaderPromise: Promise<GoogleMapsNamespace> | null = null;
let activeTimer: number | null = null;

function clearActiveTimer() {
  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
}

function browserWindow(): Window & Record<string, unknown> {
  return window as unknown as Window & Record<string, unknown>;
}

/**
 * Loads the Maps JavaScript API once per page. Concurrent callers share the same
 * promise, and a failed attempt is cleared so a retry can try again.
 */
export function loadGoogleMaps(): Promise<GoogleMapsNamespace> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(
      new GoogleMapsError("Google Maps can only load in the browser.", "NO_BROWSER"),
    );
  }

  if (window.google?.maps) return Promise.resolve(window.google);
  if (loaderPromise) return loaderPromise;

  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return Promise.reject(
      new GoogleMapsError(
        "Google Maps is not configured. Set VITE_GOOGLE_MAPS_API_KEY to enable maps.",
        "MISSING_KEY",
      ),
    );
  }

  loaderPromise = new Promise<GoogleMapsNamespace>((resolve, reject) => {
    const win = browserWindow();
    let settled = false;
    let script: HTMLScriptElement | null = null;

    const finish = (error?: GoogleMapsError) => {
      if (settled) return;
      settled = true;
      clearActiveTimer();
      delete win[GOOGLE_MAPS_CALLBACK_NAME];

      if (error) {
        loaderPromise = null;
        script?.remove();
        reject(error);
        return;
      }

      const namespace = window.google;
      if (!namespace?.maps) {
        loaderPromise = null;
        script?.remove();
        reject(new GoogleMapsError("Google Maps loaded without the expected API.", "LOAD_FAILED"));
        return;
      }

      const places = namespace.maps.places;
      // Some loading modes expose the Places API (New) through importLibrary
      // rather than on the namespace straight away.
      if (!places?.AutocompleteSuggestion && namespace.maps.importLibrary) {
        namespace.maps
          .importLibrary("places")
          .then(() => resolve(window.google ?? namespace))
          .catch(() => resolve(namespace));
        return;
      }
      resolve(namespace);
    };

    win[GOOGLE_MAPS_CALLBACK_NAME] = () => finish();
    activeTimer = window.setTimeout(() => {
      finish(new GoogleMapsError("Google Maps took too long to load.", "TIMEOUT"));
    }, GOOGLE_MAPS_LOAD_TIMEOUT_MS);

    script = document.createElement("script");
    script.id = GOOGLE_MAPS_SCRIPT_ID;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      finish(new GoogleMapsError("Google Maps could not be loaded.", "LOAD_FAILED"));
    };
    script.src =
      "https://maps.googleapis.com/maps/api/js" +
      `?key=${encodeURIComponent(apiKey)}` +
      "&libraries=places" +
      "&loading=async" +
      `&callback=${GOOGLE_MAPS_CALLBACK_NAME}` +
      "&v=weekly";
    document.head.appendChild(script);
  });

  return loaderPromise;
}

/** Test helper: clears the singleton script state without touching the network. */
export function resetGoogleMapsLoaderForTests() {
  clearActiveTimer();
  loaderPromise = null;
  if (typeof window === "undefined") return;
  delete browserWindow()[GOOGLE_MAPS_CALLBACK_NAME];
  if (typeof document !== "undefined") {
    document.getElementById(GOOGLE_MAPS_SCRIPT_ID)?.remove();
  }
}

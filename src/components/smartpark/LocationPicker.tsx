import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, LocateFixed, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MapFallback, MapLoading } from "@/components/smartpark/MapStates";
import { useGoogleMaps } from "@/components/smartpark/useGoogleMaps";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  LOCATION_MAP_ZOOM,
  coordinatesFromInputs,
  formatCoordinate,
} from "@/lib/coordinates";
import type {
  GoogleAutocompleteSuggestion,
  GoogleMapInstance,
  GoogleMarkerInstance,
  GoogleMapsListener,
  GooglePlacePrediction,
} from "@/lib/google-maps";

export type LocationPickerProps = {
  latitude: string;
  longitude: string;
  onChange: (latitude: string, longitude: string) => void;
};

const GEOLOCATION_TIMEOUT_MS = 10_000;

function geolocationErrorMessage(error: GeolocationPositionError): string {
  switch (error.code) {
    case 1:
      return "Location permission was denied. Allow location access for this site in your browser settings, or search for the address instead.";
    case 2:
      return "Your current location is unavailable right now. Check that location services are turned on, then try again or search for the address.";
    case 3:
      return "Getting your current location timed out. Check your connection and try again, or search for the address.";
    default:
      return "We couldn't get your current location. Try again, or search for the address instead.";
  }
}

function predictionLabel(prediction: GooglePlacePrediction): string {
  if (prediction.mainText?.text) return prediction.mainText.text;
  if (typeof prediction.text === "string") return prediction.text;
  return prediction.text?.text ?? "Unnamed place";
}

function predictionDetail(prediction: GooglePlacePrediction): string {
  if (prediction.secondaryText?.text) return prediction.secondaryText.text;
  if (typeof prediction.text === "object") return prediction.text?.text ?? "";
  return "";
}

function suggestionKey(prediction: GooglePlacePrediction, index: number): string {
  if (prediction.placeId) return prediction.placeId;
  return `${predictionLabel(prediction)}-${index}`;
}

/**
 * Owner map picker: Places API (New) autocomplete, a draggable marker,
 * click-to-place support and an on-demand current-location button. Coordinates
 * stay optional and remain editable in the existing latitude/longitude inputs
 * outside this component.
 */
export function LocationPicker({ latitude, longitude, onChange }: LocationPickerProps) {
  const { maps, status, error, retry } = useGoogleMaps();
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState<GoogleAutocompleteSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);

  const mapElementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const markerRef = useRef<GoogleMarkerInstance | null>(null);
  const markerListenerRef = useRef<GoogleMapsListener | null>(null);
  const onChangeRef = useRef(onChange);
  const positionRef = useRef(coordinatesFromInputs(latitude, longitude));
  const mountedRef = useRef(true);

  onChangeRef.current = onChange;
  positionRef.current = coordinatesFromInputs(latitude, longitude);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!maps || !mapElementRef.current) return;

    const initial = positionRef.current;
    let map: GoogleMapInstance;
    try {
      map = new maps.maps.Map(mapElementRef.current, {
        center: initial ?? DEFAULT_MAP_CENTER,
        zoom: initial ? LOCATION_MAP_ZOOM : DEFAULT_MAP_ZOOM,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        clickableIcons: false,
      });
    } catch {
      setMapError("The map could not be started. You can still enter coordinates manually.");
      return;
    }

    mapRef.current = map;
    const clickListener = map.addListener("click", (event) => {
      const latLng = event?.latLng;
      if (!latLng) return;
      onChangeRef.current(formatCoordinate(latLng.lat()), formatCoordinate(latLng.lng()));
    });

    return () => {
      clickListener.remove();
      markerListenerRef.current?.remove();
      markerListenerRef.current = null;
      markerRef.current?.setMap(null);
      markerRef.current = null;
      mapRef.current = null;
    };
  }, [maps]);

  useEffect(() => {
    const map = mapRef.current;
    if (!maps || !map) return;

    const position = coordinatesFromInputs(latitude, longitude);
    if (!position) {
      markerRef.current?.setMap(null);
      return;
    }

    let marker = markerRef.current;
    if (!marker) {
      try {
        marker = new maps.maps.Marker({
          map,
          position,
          draggable: true,
          title: "Drag to adjust the listing location",
          cursor: "grab",
        });
      } catch {
        setMapError(
          "The location marker could not be created. You can still enter coordinates manually.",
        );
        return;
      }

      markerRef.current = marker;
      markerListenerRef.current = marker.addListener("dragend", () => {
        const moved = markerRef.current?.getPosition();
        if (!moved) return;
        onChangeRef.current(formatCoordinate(moved.lat()), formatCoordinate(moved.lng()));
      });
    } else {
      marker.setPosition(position);
      marker.setMap(map);
    }

    map.panTo(position);
  }, [maps, latitude, longitude]);

  const autocomplete = maps?.maps.places?.AutocompleteSuggestion;

  useEffect(() => {
    const term = search.trim();
    if (status !== "ready" || term.length < 3) {
      setSuggestions([]);
      setSearching(false);
      if (term.length < 3) setSearchError(null);
      return;
    }
    if (!autocomplete) {
      setSuggestions([]);
      setSearchError(
        "Location search is unavailable right now. Drag the marker or enter coordinates manually.",
      );
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      autocomplete
        .fetchAutocompleteSuggestions({ input: term, includedRegionCodes: ["in"] })
        .then((result) => {
          if (cancelled) return;
          setSuggestions(
            (result.suggestions ?? []).filter((item) => Boolean(item.placePrediction)),
          );
        })
        .catch(() => {
          if (cancelled) return;
          setSuggestions([]);
          setSearchError("Location search failed. Drag the marker or enter coordinates manually.");
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autocomplete, search, status]);

  async function selectPrediction(prediction: GooglePlacePrediction) {
    setSearching(true);
    setSearchError(null);
    const label = predictionLabel(prediction);

    try {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: ["formattedAddress", "location"] });
      const location = place.location;
      if (!location) throw new Error("The place did not include a location.");
      const lat = location.lat();
      const lng = location.lng();
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw new Error("The place did not include valid coordinates.");
      }

      onChangeRef.current(formatCoordinate(lat), formatCoordinate(lng));
      setSearch(place.formattedAddress || label);
      setSuggestions([]);
      mapRef.current?.setZoom(LOCATION_MAP_ZOOM);
    } catch {
      setSearchError("We couldn't use that location. Try another search result.");
    } finally {
      setSearching(false);
    }
  }

  function handleUseCurrentLocation() {
    setLocationError(null);
    setLocationStatus(null);

    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setLocationError(
        "Current location needs a secure (HTTPS) connection. Search for the address or enter coordinates manually.",
      );
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError(
        "This browser doesn't support location access. Search for the address or enter coordinates manually.",
      );
      return;
    }

    const geolocation = navigator.geolocation;
    setLocating(true);

    const onSuccess = (result: GeolocationPosition) => {
      if (!mountedRef.current) return;
      setLocating(false);

      const lat = result?.coords?.latitude;
      const lng = result?.coords?.longitude;
      if (
        typeof lat !== "number" ||
        typeof lng !== "number" ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng) > 180
      ) {
        setLocationError(
          "The browser returned an invalid location. Try again, or search for the address.",
        );
        return;
      }

      const position = { lat, lng };
      const map = mapRef.current;
      map?.setCenter(position);
      map?.setZoom(LOCATION_MAP_ZOOM);

      const marker = markerRef.current;
      if (marker) {
        marker.setPosition(position);
        if (map) marker.setMap(map);
      }

      setSuggestions([]);
      setSearchError(null);
      setLocationStatus("Current location applied.");
      // Reuse the existing form synchronization so latitude/longitude, the marker
      // effect and every other listing form field stay consistent.
      onChangeRef.current(formatCoordinate(lat), formatCoordinate(lng));
    };

    const onError = (error: GeolocationPositionError) => {
      if (!mountedRef.current) return;
      setLocating(false);
      setLocationStatus(null);
      setLocationError(geolocationErrorMessage(error));
    };

    try {
      geolocation.getCurrentPosition(onSuccess, onError, {
        enableHighAccuracy: true,
        timeout: GEOLOCATION_TIMEOUT_MS,
        maximumAge: 0,
      });
    } catch {
      setLocating(false);
      setLocationError(
        "Location access is blocked in this browser context. Search for the address or enter coordinates manually.",
      );
    }
  }

  if (status === "unconfigured") {
    return (
      <MapFallback
        title="Location picker unavailable"
        description="Google Maps is not configured. Add VITE_GOOGLE_MAPS_API_KEY to enable the map, or enter latitude and longitude manually."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-2">
            <Label htmlFor="listing-location-search">Search for a location</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                id="listing-location-search"
                value={search}
                autoComplete="off"
                placeholder="Search an address, area or landmark"
                className="pl-9 pr-10"
                disabled={status === "loading"}
                onChange={(event) => setSearch(event.target.value)}
              />
              {searching && (
                <Loader2
                  className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
                  aria-hidden
                />
              )}
            </div>
          </div>

          <Button
            type="button"
            className="w-full shrink-0 sm:w-auto"
            onClick={handleUseCurrentLocation}
            disabled={locating}
            aria-busy={locating}
          >
            {locating ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <LocateFixed aria-hidden />
            )}
            Use current location
          </Button>
        </div>

        {locating && (
          <p role="status" className="text-sm text-muted-foreground">
            Getting your current location…
          </p>
        )}

        {locationError && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{locationError}</span>
          </p>
        )}

        {locationStatus && !locationError && (
          <p role="status" className="text-sm text-muted-foreground">
            {locationStatus}
          </p>
        )}

        {searchError && (
          <p role="status" className="text-sm text-muted-foreground">
            {searchError}
          </p>
        )}

        {suggestions.length > 0 && (
          <ul
            role="listbox"
            aria-label="Location suggestions"
            className="max-h-56 overflow-y-auto rounded-xl border bg-background p-1 shadow-card"
          >
            {suggestions.map((suggestion, index) => {
              const prediction = suggestion.placePrediction;
              if (!prediction) return null;
              const detail = predictionDetail(prediction);
              return (
                <li key={suggestionKey(prediction, index)} role="option" aria-selected={false}>
                  <button
                    type="button"
                    className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-soft focus-visible:bg-soft focus-visible:outline-none"
                    onClick={() => void selectPrediction(prediction)}
                  >
                    <span className="block font-medium">{predictionLabel(prediction)}</span>
                    {detail && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="relative overflow-hidden rounded-2xl border">
        {status === "loading" && <MapLoading label="Loading location map…" />}
        {status === "error" && (
          <MapFallback
            title="Map couldn't load"
            description={
              error ?? "Google Maps could not be loaded. You can still enter coordinates manually."
            }
            onRetry={retry}
          />
        )}
        {status === "ready" && (
          <>
            <div
              ref={mapElementRef}
              role="region"
              aria-label="Listing location map"
              className="h-64 w-full bg-soft"
            />
            {mapError && (
              <div className="absolute inset-0 grid place-items-center bg-background/90 p-4">
                <MapFallback title="Map unavailable" description={mapError} />
              </div>
            )}
          </>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Optional. Search for the address, use your current location, drag the marker or click the
        map to set the location. The latitude and longitude fields above stay in sync.
      </p>
    </div>
  );
}

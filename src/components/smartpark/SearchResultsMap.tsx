import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapFallback, MapLoading } from "@/components/smartpark/MapStates";
import { useGoogleMaps } from "@/components/smartpark/useGoogleMaps";
import { formatINR } from "@/lib/booking";
import { DEFAULT_MAP_CENTER, LOCATION_MAP_ZOOM, listingsWithCoordinates } from "@/lib/coordinates";
import type {
  GoogleInfoWindowInstance,
  GoogleMapInstance,
  GoogleMarkerInstance,
  GoogleMapsListener,
} from "@/lib/google-maps";
import { unitLabel, type Listing } from "@/lib/types";

function buildInfoContent(listing: Listing): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "space-y-1";

  const title = document.createElement("p");
  title.className = "font-semibold";
  title.textContent = listing.title;

  const price = document.createElement("p");
  price.textContent = `${formatINR(Number(listing.price))} / ${unitLabel[listing.price_unit]}`;

  const link = document.createElement("a");
  link.href = `/parking/${listing.id}`;
  link.textContent = "View details";
  link.target = "_blank";
  link.rel = "noreferrer";
  link.className = "font-semibold text-primary underline";

  wrapper.append(title, price, link);
  return wrapper;
}

/** Map view for approved search results that have valid coordinates. */
export function SearchResultsMap({ listings }: { listings: Listing[] }) {
  const pins = useMemo(() => listingsWithCoordinates(listings), [listings]);
  const hasPins = pins.length > 0;
  const { maps, status, error, retry } = useGoogleMaps();
  const [mapError, setMapError] = useState<string | null>(null);
  const mapElementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const markersRef = useRef<GoogleMarkerInstance[]>([]);
  const listenersRef = useRef<GoogleMapsListener[]>([]);
  const infoWindowRef = useRef<GoogleInfoWindowInstance | null>(null);
  const pinsRef = useRef(pins);

  pinsRef.current = pins;

  const clearMarkers = useCallback(() => {
    for (const listener of listenersRef.current) listener.remove();
    listenersRef.current = [];
    for (const marker of markersRef.current) marker.setMap(null);
    markersRef.current = [];
    infoWindowRef.current?.close();
    infoWindowRef.current = null;
  }, []);

  useEffect(() => {
    if (!maps || !hasPins || !mapElementRef.current) return;

    const first = pinsRef.current[0];
    let map: GoogleMapInstance;
    try {
      map = new maps.maps.Map(mapElementRef.current, {
        center: first?.position ?? DEFAULT_MAP_CENTER,
        zoom: LOCATION_MAP_ZOOM,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        clickableIcons: false,
      });
    } catch {
      setMapError("The map could not be started.");
      return;
    }

    mapRef.current = map;
    return () => {
      clearMarkers();
      mapRef.current = null;
    };
  }, [maps, hasPins, clearMarkers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!maps || !map || pins.length === 0) return;

    clearMarkers();
    const infoWindow = new maps.maps.InfoWindow();
    infoWindowRef.current = infoWindow;
    const bounds = new maps.maps.LatLngBounds();
    const currentPins = pinsRef.current;

    for (const pin of currentPins) {
      const marker = new maps.maps.Marker({
        map,
        position: pin.position,
        title: pin.listing.title,
      });
      markersRef.current.push(marker);

      const content = buildInfoContent(pin.listing);
      const listener = marker.addListener("click", () => {
        infoWindow.setContent(content);
        infoWindow.open({ map, anchor: marker });
      });
      listenersRef.current.push(listener);
      bounds.extend(pin.position);
    }

    if (currentPins.length > 1) {
      map.fitBounds(bounds);
    } else if (currentPins[0]) {
      map.setCenter(currentPins[0].position);
      map.setZoom(LOCATION_MAP_ZOOM);
    }

    return clearMarkers;
  }, [maps, pins, clearMarkers]);

  if (status === "unconfigured") {
    return (
      <MapFallback
        title="Map view unavailable"
        description="Google Maps is not configured. Switch to List view to browse every result, including listings without coordinates."
      />
    );
  }

  if (status === "loading") return <MapLoading label="Loading search results map…" />;

  if (status === "error") {
    return (
      <MapFallback
        title="Map couldn't load"
        description={
          error ?? "The map could not be loaded. Switch to List view to browse the results."
        }
        onRetry={retry}
      />
    );
  }

  if (pins.length === 0) {
    return (
      <MapFallback
        title="No map locations on this page"
        description="These listings don't have coordinates yet. Switch to List view to see all search results."
      />
    );
  }

  return (
    <section className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Showing {pins.length} of {listings.length} result{listings.length === 1 ? "" : "s"} on this
        page with map coordinates.
      </p>
      <div className="relative overflow-hidden rounded-2xl border">
        <div
          ref={mapElementRef}
          role="region"
          aria-label="Search results map"
          className="h-[28rem] w-full bg-soft"
        />
        {mapError && (
          <div className="absolute inset-0 grid place-items-center bg-background/90 p-4">
            <MapFallback
              title="Map unavailable"
              description={`${mapError} Switch to List view to browse the results.`}
            />
          </div>
        )}
      </div>
    </section>
  );
}

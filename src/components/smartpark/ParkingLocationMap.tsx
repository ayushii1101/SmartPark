import { useEffect, useRef, useState } from "react";
import { ExternalLink, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MapFallback, MapLoading } from "@/components/smartpark/MapStates";
import { useGoogleMaps } from "@/components/smartpark/useGoogleMaps";
import {
  DEFAULT_MAP_CENTER,
  LOCATION_MAP_ZOOM,
  directionsUrl,
  listingCoordinates,
} from "@/lib/coordinates";
import type {
  GoogleMapInstance,
  GoogleMarkerInstance,
  GoogleMapsListener,
} from "@/lib/google-maps";
import type { Listing } from "@/lib/types";

/** Customer-facing map for a saved listing location. */
export function ParkingLocationMap({ listing }: { listing: Listing }) {
  const position = listingCoordinates(listing);
  const hasPosition = position !== null;
  const { maps, status, error, retry } = useGoogleMaps();
  const [mapError, setMapError] = useState<string | null>(null);
  const mapElementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const markerRef = useRef<GoogleMarkerInstance | null>(null);
  const markerListenerRef = useRef<GoogleMapsListener | null>(null);
  const positionRef = useRef(position);

  positionRef.current = position;

  useEffect(() => {
    if (!maps || !hasPosition || !mapElementRef.current) return;

    const initial = positionRef.current ?? DEFAULT_MAP_CENTER;
    let map: GoogleMapInstance;
    try {
      map = new maps.maps.Map(mapElementRef.current, {
        center: initial,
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
      markerListenerRef.current?.remove();
      markerListenerRef.current = null;
      markerRef.current?.setMap(null);
      markerRef.current = null;
      mapRef.current = null;
    };
  }, [maps, hasPosition]);

  useEffect(() => {
    const map = mapRef.current;
    if (!maps || !map || !position) return;
    map.setCenter(position);
    map.setZoom(LOCATION_MAP_ZOOM);
  }, [maps, position]);

  useEffect(() => {
    const map = mapRef.current;
    if (!maps || !map || !position) return;

    let marker = markerRef.current;
    if (!marker) {
      try {
        marker = new maps.maps.Marker({
          map,
          position,
          title: listing.title,
        });
      } catch {
        setMapError("The location marker could not be created.");
        return;
      }
      markerRef.current = marker;
      markerListenerRef.current = marker.addListener("click", () => {
        map.panTo(position);
      });
    } else {
      marker.setPosition(position);
      marker.setMap(map);
    }
  }, [maps, position, listing.title]);

  const directions = position ? directionsUrl(position) : null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <MapPin className="size-5 text-primary" aria-hidden /> Location
        </h2>
        {directions && (
          <Button asChild variant="outline" size="sm">
            <a href={directions} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden /> Open in Google Maps
            </a>
          </Button>
        )}
      </div>

      {!position ? (
        <MapFallback
          title="Map location not provided"
          description="This listing doesn't have saved coordinates. Use the address above to find the parking space."
        />
      ) : status === "unconfigured" ? (
        <MapFallback
          title="Map unavailable"
          description="Google Maps is not configured for this site. You can still open the saved location in Google Maps using the directions link."
        />
      ) : status === "loading" ? (
        <MapLoading label="Loading location map…" />
      ) : status === "error" ? (
        <MapFallback
          title="Map couldn't load"
          description={
            error ?? "The map could not be loaded. You can still open the location in Google Maps."
          }
          onRetry={retry}
        />
      ) : (
        <div className="relative overflow-hidden rounded-2xl border">
          <div
            ref={mapElementRef}
            role="region"
            aria-label="Parking listing location map"
            className="h-72 w-full bg-soft"
          />
          {mapError && (
            <div className="absolute inset-0 grid place-items-center bg-background/90 p-4">
              <MapFallback
                title="Map unavailable"
                description={`${mapError} You can still open the location in Google Maps.`}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

import { useCallback, useEffect, useState } from "react";
import {
  isGoogleMapsConfigured,
  loadGoogleMaps,
  type GoogleMapsNamespace,
} from "@/lib/google-maps";

export type GoogleMapsLoadStatus = "loading" | "ready" | "error" | "unconfigured";

type GoogleMapsState = {
  status: GoogleMapsLoadStatus;
  maps: GoogleMapsNamespace | null;
  error: string | null;
};

function initialState(configured: boolean): GoogleMapsState {
  return {
    status: configured ? "loading" : "unconfigured",
    maps: null,
    error: null,
  };
}

/**
 * Loads the Maps JavaScript API for a component. A missing key and network or
 * script failures are returned as state instead of breaking the surrounding page.
 */
export function useGoogleMaps() {
  const configured = isGoogleMapsConfigured();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<GoogleMapsState>(() => initialState(configured));

  useEffect(() => {
    if (!configured) {
      setState({ status: "unconfigured", maps: null, error: null });
      return;
    }

    let cancelled = false;
    setState((previous) =>
      previous.status === "ready" && previous.maps
        ? previous
        : { status: "loading", maps: null, error: null },
    );

    loadGoogleMaps()
      .then((maps) => {
        if (!cancelled) setState({ status: "ready", maps, error: null });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            status: "error",
            maps: null,
            error: error instanceof Error ? error.message : "Google Maps could not be loaded.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [configured, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { ...state, configured, retry };
}

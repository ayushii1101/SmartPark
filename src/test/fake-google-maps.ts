import type {
  GoogleAutocompleteSuggestion,
  GoogleAutocompleteSuggestionRequest,
  GoogleMapsNamespace,
  LatLngLiteral,
} from "@/lib/google-maps";

export type FakeListener = {
  event: string;
  handler: (event?: unknown) => void;
  removed: boolean;
  remove: () => void;
};

function makeListener(
  listeners: FakeListener[],
  event: string,
  handler: (event?: unknown) => void,
): FakeListener {
  const listener: FakeListener = {
    event,
    handler,
    removed: false,
    remove: () => {
      listener.removed = true;
    },
  };
  listeners.push(listener);
  return listener;
}

export class FakeMap {
  static instances: FakeMap[] = [];
  readonly listeners: FakeListener[] = [];
  center: LatLngLiteral;
  zoom: number;
  fittedBounds: FakeLatLngBounds | null = null;

  constructor(
    readonly element: HTMLElement,
    readonly options: Record<string, unknown>,
  ) {
    this.center = (options["center"] as LatLngLiteral | undefined) ?? { lat: 0, lng: 0 };
    this.zoom = typeof options["zoom"] === "number" ? options["zoom"] : 0;
    FakeMap.instances.push(this);
  }

  addListener(event: string, handler: (event?: unknown) => void) {
    return makeListener(this.listeners, event, handler);
  }

  setCenter(position: LatLngLiteral) {
    this.center = position;
  }

  setZoom(zoom: number) {
    this.zoom = zoom;
  }

  panTo(position: LatLngLiteral) {
    this.center = position;
  }

  fitBounds(bounds: FakeLatLngBounds) {
    this.fittedBounds = bounds;
  }
}

export class FakeMarker {
  static instances: FakeMarker[] = [];
  readonly listeners: FakeListener[] = [];
  position: LatLngLiteral | null;
  map: unknown;

  constructor(readonly options: Record<string, unknown>) {
    this.position = (options["position"] as LatLngLiteral | undefined) ?? null;
    this.map = options["map"];
    FakeMarker.instances.push(this);
  }

  addListener(event: string, handler: (event?: unknown) => void) {
    return makeListener(this.listeners, event, handler);
  }

  setPosition(position: LatLngLiteral) {
    this.position = position;
  }

  getPosition() {
    const position = this.position;
    return position ? { lat: () => position.lat, lng: () => position.lng } : null;
  }

  setMap(map: unknown) {
    this.map = map;
  }
}

export class FakeInfoWindow {
  static instances: FakeInfoWindow[] = [];
  content: string | HTMLElement | null = null;
  opened: { map: unknown; anchor?: unknown } | null = null;
  closed = false;

  constructor() {
    FakeInfoWindow.instances.push(this);
  }

  setContent(content: string | HTMLElement) {
    this.content = content;
  }

  open(options: { map: unknown; anchor?: unknown }) {
    this.opened = options;
  }

  close() {
    this.closed = true;
  }
}

export class FakeLatLngBounds {
  readonly positions: LatLngLiteral[] = [];

  extend(position: LatLngLiteral) {
    this.positions.push(position);
  }
}

export type FakeGoogleMapsOptions = {
  withPlaces?: boolean | undefined;
  fetchAutocompleteSuggestions?:
    | ((
        request: GoogleAutocompleteSuggestionRequest,
      ) => Promise<{ suggestions?: GoogleAutocompleteSuggestion[] | null }>)
    | undefined;
};

export function createFakeGoogleMaps(options: FakeGoogleMapsOptions = {}): GoogleMapsNamespace {
  const places =
    options.withPlaces === false
      ? undefined
      : {
          AutocompleteSuggestion: {
            fetchAutocompleteSuggestions:
              options.fetchAutocompleteSuggestions ??
              (async () => ({ suggestions: [] as GoogleAutocompleteSuggestion[] })),
          },
        };

  return {
    maps: {
      Map: FakeMap as unknown as GoogleMapsNamespace["maps"]["Map"],
      Marker: FakeMarker as unknown as GoogleMapsNamespace["maps"]["Marker"],
      InfoWindow: FakeInfoWindow as unknown as GoogleMapsNamespace["maps"]["InfoWindow"],
      LatLngBounds: FakeLatLngBounds as unknown as GoogleMapsNamespace["maps"]["LatLngBounds"],
      ...(places ? { places } : {}),
    },
  };
}

export function resetFakeGoogleMaps() {
  FakeMap.instances.length = 0;
  FakeMarker.instances.length = 0;
  FakeInfoWindow.instances.length = 0;
}

export function listenerFor(
  target: { readonly listeners: FakeListener[] },
  event: string,
): FakeListener {
  const listener = target.listeners.find((candidate) => candidate.event === event);
  if (!listener) throw new Error(`No ${event} listener was registered`);
  return listener;
}

import type { CalendarEvent, TravelTimeSource } from '../domain.js';

export const COMPUTE_ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';

const MAX_CACHED_EVENTS = 500;

export interface GoogleRoutesOptions {
  homeAddress: string;
  apiKey: string;
  fetch?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  onError?: (error: unknown, event: CalendarEvent) => void;
}

interface CachedRoute {
  location: string;
  start: number;
  minutes: Promise<number | null>;
}

export class GoogleRoutesTravelTime implements TravelTimeSource {
  private readonly cache = new Map<string, CachedRoute>();
  private readonly fetch: typeof fetch;
  private readonly now: () => Date;
  private readonly timeoutMs: number;
  private readonly onError: (error: unknown, event: CalendarEvent) => void;

  constructor(private readonly options: GoogleRoutesOptions) {
    this.fetch = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? (() => new Date());
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.onError =
      options.onError ??
      ((error, event) => {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`Drive time lookup failed for event ${event.id}: ${message}`);
      });
  }

  driveMinutes(event: CalendarEvent, departAt: Date): Promise<number | null> {
    const location = event.location;
    if (location === null) return Promise.resolve(null);

    const start = event.start.getTime();
    const cached = this.cache.get(event.id);
    if (cached?.location === location && cached.start === start) return cached.minutes;

    const minutes = this.computeMinutes(location, departAt).catch((error: unknown) => {
      // Forget failures so the next check tries again; only real drive times are kept.
      if (this.cache.get(event.id)?.minutes === minutes) this.cache.delete(event.id);
      try {
        this.onError(error, event);
      } catch {
        // A failing logger must not turn into a rejection.
      }
      return null;
    });
    this.cache.delete(event.id);
    this.cache.set(event.id, { location, start, minutes });
    if (this.cache.size > MAX_CACHED_EVENTS) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return minutes;
  }

  private async computeMinutes(destination: string, departAt: Date): Promise<number | null> {
    const body: Record<string, unknown> = {
      origin: { address: this.options.homeAddress },
      destination: { address: destination },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
    };
    // The API rejects a departure time in the past and defaults to "now" when it's omitted,
    // so leaving it out is how a past departAt gets clamped to now.
    if (departAt > this.now()) body.departureTime = departAt.toISOString();

    const response = await this.fetch(COMPUTE_ROUTES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': this.options.apiKey,
        'X-Goog-FieldMask': 'routes.duration',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`Routes API returned ${response.status}: ${detail}`);
    }

    const duration = firstRouteDuration(await response.json());
    if (duration === undefined) throw new Error('Routes API found no route');
    const seconds = /^(\d+(?:\.\d+)?)s$/.exec(duration)?.[1];
    if (seconds === undefined) throw new Error(`Unexpected route duration ${duration}`);
    return Math.ceil(Number(seconds) / 60);
  }
}

function firstRouteDuration(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('routes' in data)) return undefined;
  if (!Array.isArray(data.routes)) return undefined;
  const route: unknown = data.routes[0];
  if (typeof route !== 'object' || route === null || !('duration' in route)) return undefined;
  return typeof route.duration === 'string' ? route.duration : undefined;
}

/** What the lamp should be showing right now. `none` means leave the lamp alone. */
export type LampState = 'none' | 'green' | 'red' | 'warmWhite';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export const GREEN: Rgb = { r: 0, g: 255, b: 0 };
export const RED: Rgb = { r: 255, g: 0, b: 0 };
export const WARM_WHITE_K = 2700;

/** A timed event from the primary calendar that may trigger the lamp. */
export interface CalendarEvent {
  id: string;
  summary: string;
  start: Date;
  end: Date;
  /** Free-text location as entered in the calendar, or null when empty. */
  location: string | null;
}

export interface CalendarSource {
  /**
   * Events that overlap [from, to] (including ones already in progress), earliest start first.
   * All-day, declined, cancelled and non-default event types are already removed.
   */
  upcomingEvents(from: Date, to: Date): Promise<CalendarEvent[]>;
}

export interface TravelTimeSource {
  /**
   * Traffic-aware drive time from home to the event's location, in minutes.
   * `departAt` is the estimated leave time; implementations may clamp it to now.
   * Resolves null when the event has no location or routing fails, never rejects.
   */
  driveMinutes(event: CalendarEvent, departAt: Date): Promise<number | null>;
}

export interface LampDeviceState {
  on: boolean;
  rgb: Rgb | null;
  colorTempK: number | null;
  brightness: number | null;
}

export interface LampDriver {
  turnOn(): Promise<void>;
  setRgb(color: Rgb): Promise<void>;
  setColorTemp(kelvin: number): Promise<void>;
  getState(): Promise<LampDeviceState>;
}

export interface PlanInput {
  /** Output of CalendarSource.upcomingEvents, earliest start first. */
  events: readonly CalendarEvent[];
  /** Drive minutes by event id; null or missing means treat as no location. */
  driveMinutes: ReadonlyMap<string, number | null>;
  now: Date;
}

export interface Plan {
  state: LampState;
  /** When the desired state next changes, or null when nothing is upcoming. */
  nextChangeAt: Date | null;
}

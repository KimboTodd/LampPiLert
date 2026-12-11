import type {
  CalendarEvent,
  CalendarSource,
  LampDeviceState,
  LampDriver,
  Rgb,
  TravelTimeSource,
} from '../domain.js';

export function makeEvent(overrides: Partial<CalendarEvent> & { start: Date }): CalendarEvent {
  return {
    id: `event-${overrides.start.toISOString()}`,
    summary: 'Test event',
    end: new Date(overrides.start.getTime() + 60 * 60_000),
    location: null,
    ...overrides,
  };
}

export class FakeCalendar implements CalendarSource {
  constructor(public events: CalendarEvent[] = []) {}

  async upcomingEvents(from: Date, to: Date): Promise<CalendarEvent[]> {
    return this.events
      .filter((e) => e.end > from && e.start < to)
      .toSorted((a, b) => a.start.getTime() - b.start.getTime());
  }
}

export class FakeTravel implements TravelTimeSource {
  readonly calls: { eventId: string; departAt: Date }[] = [];

  constructor(public minutesByEventId: Map<string, number | null> = new Map()) {}

  async driveMinutes(event: CalendarEvent, departAt: Date): Promise<number | null> {
    this.calls.push({ eventId: event.id, departAt });
    if (event.location === null) return null;
    return this.minutesByEventId.get(event.id) ?? null;
  }
}

export type LampCommand =
  | { type: 'turnOn' }
  | { type: 'setRgb'; color: Rgb }
  | { type: 'setColorTemp'; kelvin: number };

export class FakeLamp implements LampDriver {
  readonly commands: LampCommand[] = [];

  constructor(
    public state: LampDeviceState = { on: false, rgb: null, colorTempK: null, brightness: null },
  ) {}

  async turnOn(): Promise<void> {
    this.commands.push({ type: 'turnOn' });
    this.state = { ...this.state, on: true };
  }

  async setRgb(color: Rgb): Promise<void> {
    this.commands.push({ type: 'setRgb', color });
    this.state = { ...this.state, rgb: color, colorTempK: null };
  }

  async setColorTemp(kelvin: number): Promise<void> {
    this.commands.push({ type: 'setColorTemp', kelvin });
    this.state = { ...this.state, colorTempK: kelvin, rgb: null };
  }

  async getState(): Promise<LampDeviceState> {
    return this.state;
  }
}

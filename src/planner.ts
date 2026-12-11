import type { CalendarEvent, LampState, Plan, PlanInput } from './domain.js';

const MINUTE_MS = 60_000;

/** Added to the drive time to get the leave time (R2). */
export const LEAVE_BUFFER_MIN = 2;
/** Green this long before the leave time (R3). */
export const GREEN_BEFORE_LEAVE_MIN = 7;
/** Red this long before the leave time (R4). */
export const RED_BEFORE_LEAVE_MIN = 2;
/** Green this long before start when the event has no usable drive time (R5). */
export const NO_LOCATION_GREEN_BEFORE_START_MIN = 5;
/**
 * How long after an event starts the planner keeps asking for warm white (R6).
 * Longer than the 5-minute check so a late timer or check still sees it; the executor
 * sends it once. After this the event is done and the planner moves on.
 */
export const WARM_WHITE_WINDOW_MIN = 10;

export interface EventTimeline {
  green: Date;
  /** Null when the event has no usable drive time. */
  red: Date | null;
  start: Date;
  warmWhiteEnds: Date;
}

/**
 * The phase boundaries for one event. A null, missing, negative or non-finite drive time
 * is treated as no location.
 */
export function eventTimeline(
  event: CalendarEvent,
  driveMinutes: number | null | undefined,
): EventTimeline {
  const start = event.start.getTime();
  const warmWhiteEnds = new Date(start + WARM_WHITE_WINDOW_MIN * MINUTE_MS);
  if (!isUsableDrive(driveMinutes)) {
    return {
      green: new Date(start - NO_LOCATION_GREEN_BEFORE_START_MIN * MINUTE_MS),
      red: null,
      start: event.start,
      warmWhiteEnds,
    };
  }
  const leave = leaveTime(event, driveMinutes).getTime();
  return {
    green: new Date(leave - GREEN_BEFORE_LEAVE_MIN * MINUTE_MS),
    red: new Date(leave - RED_BEFORE_LEAVE_MIN * MINUTE_MS),
    start: event.start,
    warmWhiteEnds,
  };
}

/** Start minus drive time minus the buffer (R2). */
export function leaveTime(event: CalendarEvent, driveMinutes: number): Date {
  return new Date(event.start.getTime() - (driveMinutes + LEAVE_BUFFER_MIN) * MINUTE_MS);
}

/**
 * The events the planner will look at for `now`, so callers only fetch drive times for those.
 * An event that started more than WARM_WHITE_WINDOW_MIN ago is finished as far as the lamp is
 * concerned and is skipped, even though it is still in progress.
 * Skateboard plans for the next event only; Scooter widens this to every upcoming event.
 */
export function eventsToPlan(events: readonly CalendarEvent[], now: Date): CalendarEvent[] {
  const next = events
    .filter((e) => now.getTime() < e.start.getTime() + WARM_WHITE_WINDOW_MIN * MINUTE_MS)
    .toSorted((a, b) => a.start.getTime() - b.start.getTime())[0];
  return next ? [next] : [];
}

/**
 * What the lamp should show at `now` and when that next changes.
 * Phases are half-open: green from its time until red (or start), red until start, warm white
 * from start until WARM_WHITE_WINDOW_MIN later, then `none`.
 */
export function plan(input: PlanInput): Plan {
  const [event] = eventsToPlan(input.events, input.now);
  if (!event) return { state: 'none', nextChangeAt: null };

  const timeline = eventTimeline(event, input.driveMinutes.get(event.id));
  const now = input.now.getTime();
  const phases: [Date | null, LampState][] = [
    [timeline.green, 'green'],
    [timeline.red, 'red'],
    [timeline.start, 'warmWhite'],
    [timeline.warmWhiteEnds, 'none'],
  ];

  let state: LampState = 'none';
  let nextChangeAt: Date | null = null;
  for (const [at, phaseState] of phases) {
    if (at === null) continue;
    if (at.getTime() <= now) {
      state = phaseState;
    } else {
      nextChangeAt = at;
      break;
    }
  }
  return { state, nextChangeAt };
}

function isUsableDrive(minutes: number | null | undefined): minutes is number {
  return typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0;
}

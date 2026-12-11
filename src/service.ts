import type {
  CalendarEvent,
  CalendarSource,
  LampDriver,
  PlanInput,
  TravelTimeSource,
} from './domain.js';
import { Executor } from './executor.js';
import { eventsToPlan, leaveTime, plan } from './planner.js';

export const CHECK_INTERVAL_MS = 5 * 60_000;
/** How far ahead to read the calendar. Covers the longest plausible drive plus buffers. */
export const LOOKAHEAD_MS = 4 * 60 * 60_000;

export interface ServiceLogger {
  error(message: string, error: unknown): void;
}

export interface ServiceDeps {
  calendar: CalendarSource;
  travel: TravelTimeSource;
  lamp: LampDriver;
  logger?: ServiceLogger;
  checkIntervalMs?: number;
  lookaheadMs?: number;
}

export interface Service {
  /** Runs the first check, then checks every interval until `stop`. */
  start(): Promise<void>;
  stop(): void;
  /** Refreshes the calendar and drive times, then re-plans. Never rejects. */
  check(): Promise<void>;
}

/**
 * Checks the calendar on an interval and sets a timer for the planner's next change, so the
 * lamp changes on time between checks. The timer only re-plans from the last fetched data.
 * Any failing call is logged and retried on the next check; the previous timer stays set when
 * the calendar can't be read.
 */
export function createService(deps: ServiceDeps): Service {
  const { calendar, travel, logger = console } = deps;
  const checkIntervalMs = deps.checkIntervalMs ?? CHECK_INTERVAL_MS;
  const lookaheadMs = deps.lookaheadMs ?? LOOKAHEAD_MS;
  const executor = new Executor(deps.lamp);

  let events: CalendarEvent[] = [];
  let driveMinutes = new Map<string, number | null>();
  let interval: ReturnType<typeof setInterval> | undefined;
  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  // Checks and timers share state, so they run one at a time.
  let queue: Promise<void> = Promise.resolve();

  const serial = (task: () => Promise<void>): Promise<void> => {
    queue = queue.then(task, task);
    return queue;
  };

  const refresh = async (): Promise<void> => {
    const now = new Date();
    try {
      events = await calendar.upcomingEvents(now, new Date(now.getTime() + lookaheadMs));
    } catch (error) {
      logger.error('Calendar check failed; will retry on the next check', error);
      return;
    }
    const previous = driveMinutes;
    driveMinutes = new Map();
    await replan(previous);
  };

  const fetchDrive = async (
    event: CalendarEvent,
    lastKnown: number | null,
    now: Date,
  ): Promise<number | null> => {
    // Estimated leave time from the last known drive; before the first answer, start minus the buffer.
    const estimate = leaveTime(event, lastKnown ?? 0);
    const departAt = estimate < now ? now : estimate;
    try {
      return await travel.driveMinutes(event, departAt);
    } catch (error) {
      logger.error(`Drive time failed for ${event.id}; treating it as having no location`, error);
      return null;
    }
  };

  /**
   * Re-plans for now. Fetches drive time for any planned event that has none yet, which also
   * covers a timer moving on to the next event between checks.
   */
  const replan = async (lastKnown: ReadonlyMap<string, number | null> = driveMinutes) => {
    if (!running) return;
    const now = new Date();
    await Promise.all(
      eventsToPlan(events, now)
        .filter((event) => !driveMinutes.has(event.id))
        .map(async (event) => {
          driveMinutes.set(event.id, await fetchDrive(event, lastKnown.get(event.id) ?? null, now));
        }),
    );
    if (!running) return;
    const input: PlanInput = { events, driveMinutes, now: new Date() };
    const { state, nextChangeAt } = plan(input);
    clearTimeout(changeTimer);
    changeTimer = undefined;
    if (nextChangeAt) {
      const delay = Math.max(0, nextChangeAt.getTime() - input.now.getTime());
      changeTimer = setTimeout(() => void serial(() => replan()), delay);
    }
    try {
      await executor.apply(state);
    } catch (error) {
      logger.error(`Lamp command for ${state} failed; will retry on the next check`, error);
    }
  };

  return {
    async start() {
      if (running) return;
      running = true;
      interval = setInterval(() => void serial(refresh), checkIntervalMs);
      await serial(refresh);
    },
    stop() {
      running = false;
      clearInterval(interval);
      clearTimeout(changeTimer);
      interval = undefined;
      changeTimer = undefined;
    },
    check() {
      return serial(refresh);
    },
  };
}

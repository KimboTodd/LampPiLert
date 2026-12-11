import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GREEN, RED, WARM_WHITE_K } from './domain.js';
import { createService, type Service } from './service.js';
import { FakeCalendar, FakeLamp, FakeTravel, makeEvent } from './testing/fakes.js';

const MINUTE = 60_000;
const at = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00Z`);
const silent = { error: vi.fn<(message: string, error: unknown) => void>() };

let running: Service | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  silent.error.mockClear();
});

afterEach(() => {
  running?.stop();
  running = undefined;
  vi.useRealTimers();
});

function setup(startAt: string, calendar = new FakeCalendar(), travel = new FakeTravel()) {
  vi.setSystemTime(at(startAt));
  const lamp = new FakeLamp({ on: true, rgb: null, colorTempK: 4000, brightness: 80 });
  running = createService({ calendar, travel, lamp, logger: silent });
  return { lamp, calendar, travel, service: running };
}

/** Lamp commands with the time each was sent. */
function recordTimes(lamp: FakeLamp) {
  const log: { at: string; command: unknown }[] = [];
  const push = lamp.commands.push.bind(lamp.commands);
  lamp.commands.push = (...commands) => {
    for (const command of commands)
      log.push({ at: new Date().toISOString().slice(11, 19), command });
    return push(...commands);
  };
  return log;
}

describe('service', () => {
  it('runs the worked example on time, between checks', async () => {
    const event = makeEvent({ id: 'dentist', start: at('10:00'), location: '1 Main St' });
    const { lamp, service } = setup(
      '09:01',
      new FakeCalendar([event]),
      new FakeTravel(new Map([['dentist', 23]])),
    );
    const log = recordTimes(lamp);

    await service.start();
    await vi.advanceTimersByTimeAsync(2 * 60 * MINUTE);

    expect(log).toEqual([
      { at: '09:28:00', command: { type: 'setRgb', color: GREEN } },
      { at: '09:33:00', command: { type: 'setRgb', color: RED } },
      { at: '10:00:00', command: { type: 'setColorTemp', kelvin: WARM_WHITE_K } },
    ]);
  });

  it('goes green then warm white for an event without a location', async () => {
    const event = makeEvent({ id: 'call', start: at('14:00') });
    const { lamp, service } = setup('13:00', new FakeCalendar([event]));
    const log = recordTimes(lamp);

    await service.start();
    await vi.advanceTimersByTimeAsync(2 * 60 * MINUTE);

    expect(log).toEqual([
      { at: '13:55:00', command: { type: 'setRgb', color: GREEN } },
      { at: '14:00:00', command: { type: 'setColorTemp', kelvin: WARM_WHITE_K } },
    ]);
  });

  it('never touches the lamp on a day with no events', async () => {
    const { lamp, service } = setup('06:00');
    await service.start();
    await vi.advanceTimersByTimeAsync(24 * 60 * MINUTE);
    expect(lamp.commands).toEqual([]);
  });

  it('checks the calendar every 5 minutes', async () => {
    const calendar = new FakeCalendar();
    const spy = vi.spyOn(calendar, 'upcomingEvents');
    const { service } = setup('09:00', calendar);
    await service.start();
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(spy).toHaveBeenCalledTimes(7);
    expect(spy).toHaveBeenLastCalledWith(at('09:30'), at('13:30'));
  });

  it('picks up an event added after start on the next check', async () => {
    const calendar = new FakeCalendar();
    const { lamp, service } = setup('09:00', calendar);
    const log = recordTimes(lamp);
    await service.start();

    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    calendar.events.push(makeEvent({ id: 'call', start: at('09:30') }));
    await vi.advanceTimersByTimeAsync(30 * MINUTE);

    expect(log.map((l) => l.at)).toEqual(['09:25:00', '09:30:00']);
  });

  it('sends warm white once even when its timer fires late', async () => {
    const event = makeEvent({ id: 'call', start: at('14:00') });
    const { lamp, service } = setup('13:56', new FakeCalendar([event]));
    await service.start();
    expect(lamp.commands).toEqual([{ type: 'setRgb', color: GREEN }]);

    // Jump past start without letting timers run, as if the host was paused.
    vi.setSystemTime(new Date(at('14:00').getTime() + 4 * MINUTE));
    await vi.advanceTimersByTimeAsync(60 * MINUTE);

    expect(lamp.commands).toEqual([
      { type: 'setRgb', color: GREEN },
      { type: 'setColorTemp', kelvin: WARM_WHITE_K },
    ]);
  });

  it('does not send warm white for an event already in progress at startup', async () => {
    const event = makeEvent({ id: 'call', start: at('14:00') });
    const { lamp, service } = setup('14:02', new FakeCalendar([event]));
    await service.start();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(lamp.commands).toEqual([]);
  });

  it.each([
    ['deleted', (calendar: FakeCalendar) => calendar.events.splice(0)],
    [
      'moved later',
      (calendar: FakeCalendar) =>
        (calendar.events = [makeEvent({ id: 'dentist', start: at('12:00'), location: 'x' })]),
    ],
  ])('ends the alert with warm white when the event is %s mid-alert', async (_, change) => {
    const event = makeEvent({ id: 'dentist', start: at('10:00'), location: '1 Main St' });
    const calendar = new FakeCalendar([event]);
    const travel = new FakeTravel(new Map([['dentist', 23]]));
    const { lamp, service } = setup('09:20', calendar, travel);
    const log = recordTimes(lamp);
    await service.start();

    await vi.advanceTimersByTimeAsync(9 * MINUTE);
    change(calendar);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);

    expect(log).toEqual([
      { at: '09:28:00', command: { type: 'setRgb', color: GREEN } },
      { at: '09:30:00', command: { type: 'setColorTemp', kelvin: WARM_WHITE_K } },
    ]);
  });

  it('asks for drive time with the estimated leave time', async () => {
    const event = makeEvent({ id: 'dentist', start: at('10:00'), location: '1 Main St' });
    const travel = new FakeTravel(new Map([['dentist', 23]]));
    const { service } = setup('08:00', new FakeCalendar([event]), travel);
    await service.start();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(travel.calls).toEqual([
      // Before any drive time is known: start minus the 2-minute buffer.
      { eventId: 'dentist', departAt: at('09:58') },
      { eventId: 'dentist', departAt: at('09:35') },
    ]);
  });

  it('never asks for a departure in the past', async () => {
    const event = makeEvent({ id: 'dentist', start: at('10:00'), location: '1 Main St' });
    const travel = new FakeTravel(new Map([['dentist', 23]]));
    const { service } = setup('09:59', new FakeCalendar([event]), travel);
    await service.start();
    expect(travel.calls).toEqual([{ eventId: 'dentist', departAt: at('09:59') }]);
  });

  it('only asks for drive time for the event being planned', async () => {
    const a = makeEvent({ id: 'a', start: at('10:00'), location: 'x' });
    const b = makeEvent({ id: 'b', start: at('11:00'), location: 'y' });
    const travel = new FakeTravel();
    const { service } = setup('09:00', new FakeCalendar([a, b]), travel);
    await service.start();
    expect(travel.calls.map((c) => c.eventId)).toEqual(['a']);
  });

  it("fetches the next event's drive time as soon as the previous event is done", async () => {
    const first = makeEvent({ id: 'a', start: at('10:00') });
    const next = makeEvent({ id: 'b', start: at('10:50'), location: '1 Main St' });
    const travel = new FakeTravel(new Map([['b', 30]]));
    // Checks at 10:07 and 10:12; a's warm white ends at 10:10 and b's green is due at 10:11.
    const { lamp, service } = setup('09:02', new FakeCalendar([first, next]), travel);
    const log = recordTimes(lamp);
    await service.start();
    await vi.advanceTimersByTimeAsync(2 * 60 * MINUTE);
    expect(log).toEqual([
      { at: '09:55:00', command: { type: 'setRgb', color: GREEN } },
      { at: '10:00:00', command: { type: 'setColorTemp', kelvin: WARM_WHITE_K } },
      { at: '10:11:00', command: { type: 'setRgb', color: GREEN } },
      { at: '10:16:00', command: { type: 'setRgb', color: RED } },
      { at: '10:50:00', command: { type: 'setColorTemp', kelvin: WARM_WHITE_K } },
    ]);
  });

  describe('failures', () => {
    it('keeps going when the calendar fails, and keeps the timer it had', async () => {
      const event = makeEvent({ id: 'call', start: at('14:00') });
      const calendar = new FakeCalendar([event]);
      const { lamp, service } = setup('13:40', calendar);
      const log = recordTimes(lamp);
      await service.start();

      calendar.upcomingEvents = () => Promise.reject(new Error('Google 503'));
      await vi.advanceTimersByTimeAsync(30 * MINUTE);

      expect(log.map((l) => l.at)).toEqual(['13:55:00', '14:00:00']);
      expect(silent.error).toHaveBeenCalled();
    });

    it('treats a rejecting travel source as no location', async () => {
      const event = makeEvent({ id: 'dentist', start: at('10:00'), location: '1 Main St' });
      const travel = new FakeTravel();
      travel.driveMinutes = () => Promise.reject(new Error('Routes down'));
      const { lamp, service } = setup('09:00', new FakeCalendar([event]), travel);
      const log = recordTimes(lamp);
      await service.start();
      await vi.advanceTimersByTimeAsync(60 * MINUTE);
      expect(log.map((l) => l.at)).toEqual(['09:55:00', '10:00:00']);
    });

    it('retries a failed lamp command on the next check', async () => {
      const event = makeEvent({ id: 'call', start: at('14:00') });
      const { lamp, service } = setup('13:52', new FakeCalendar([event]));
      const setRgb = lamp.setRgb.bind(lamp);
      lamp.setRgb = () => Promise.reject(new Error('Govee 500'));
      const log = recordTimes(lamp);
      await service.start();

      await vi.advanceTimersByTimeAsync(4 * MINUTE);
      expect(log).toEqual([]);
      lamp.setRgb = setRgb;
      await vi.advanceTimersByTimeAsync(10 * MINUTE);

      expect(log).toEqual([
        { at: '13:57:00', command: { type: 'setRgb', color: GREEN } },
        { at: '14:00:00', command: { type: 'setColorTemp', kelvin: WARM_WHITE_K } },
      ]);
    });
  });

  it('does nothing more when stopped while waiting for drive time', async () => {
    const event = makeEvent({ id: 'dentist', start: at('10:00'), location: '1 Main St' });
    const travel = new FakeTravel();
    const drive = Promise.withResolvers<number | null>();
    travel.driveMinutes = () => drive.promise;
    const { lamp, service } = setup('09:50', new FakeCalendar([event]), travel);
    const started = service.start();
    await vi.advanceTimersByTimeAsync(0);

    service.stop();
    drive.resolve(5);
    await started;
    await vi.advanceTimersByTimeAsync(2 * 60 * MINUTE);

    expect(lamp.commands).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops checking and changing after stop', async () => {
    const event = makeEvent({ id: 'call', start: at('14:00') });
    const calendar = new FakeCalendar([event]);
    const spy = vi.spyOn(calendar, 'upcomingEvents');
    const { lamp, service } = setup('13:00', calendar);
    await service.start();
    service.stop();
    await vi.advanceTimersByTimeAsync(2 * 60 * MINUTE);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(lamp.commands).toEqual([]);
  });
});

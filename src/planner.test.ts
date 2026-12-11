import { describe, expect, it } from 'vitest';
import type { CalendarEvent, Plan } from './domain.js';
import { eventsToPlan, plan } from './planner.js';
import { makeEvent } from './testing/fakes.js';

const at = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00Z`);

function planAt(
  now: string,
  events: CalendarEvent[],
  drives: Record<string, number | null> = {},
): Plan {
  return plan({ events, driveMinutes: new Map(Object.entries(drives)), now: at(now) });
}

describe('plan', () => {
  describe('worked example: event at 10:00, 23 min drive', () => {
    const event = makeEvent({ id: 'dentist', start: at('10:00'), location: '1 Main St' });
    const drives = { dentist: 23 };

    it.each([
      ['09:00', 'none', '09:28'],
      ['09:27', 'none', '09:28'],
      ['09:28', 'green', '09:33'],
      ['09:32', 'green', '09:33'],
      ['09:33', 'red', '10:00'],
      ['09:59', 'red', '10:00'],
      ['10:00', 'warmWhite', '10:10'],
      ['10:09', 'warmWhite', '10:10'],
    ] as const)('at %s shows %s until %s', (now, state, next) => {
      expect(planAt(now, [event], drives)).toEqual({ state, nextChangeAt: at(next) });
    });

    it('is done with the event once warm white has had its window', () => {
      expect(planAt('10:10', [event], drives)).toEqual({ state: 'none', nextChangeAt: null });
      expect(planAt('10:45', [event], drives)).toEqual({ state: 'none', nextChangeAt: null });
    });
  });

  describe('event without a location', () => {
    const event = makeEvent({ id: 'call', start: at('14:00') });

    it.each([
      ['13:00', 'none', '13:55'],
      ['13:55', 'green', '14:00'],
      ['13:59', 'green', '14:00'],
      ['14:00', 'warmWhite', '14:10'],
    ] as const)('at %s shows %s until %s, never red', (now, state, next) => {
      expect(planAt(now, [event])).toEqual({ state, nextChangeAt: at(next) });
    });

    it.each([
      ['a null drive time', null],
      ['a negative drive time', -4],
      ['a non-finite drive time', Number.NaN],
    ])('treats a located event with %s the same way', (_, minutes) => {
      const located = makeEvent({ id: 'call', start: at('14:00'), location: 'Somewhere' });
      expect(planAt('13:56', [located], { call: minutes })).toEqual({
        state: 'green',
        nextChangeAt: at('14:00'),
      });
    });
  });

  it('shows nothing when nothing is upcoming', () => {
    expect(planAt('09:00', [])).toEqual({ state: 'none', nextChangeAt: null });
  });

  it('works with fractional drive times', () => {
    const event = makeEvent({ id: 'e', start: at('10:00'), location: 'x' });
    expect(planAt('09:30', [event], { e: 22.5 })).toEqual({
      state: 'green',
      nextChangeAt: new Date(at('09:33').getTime() + 30_000),
    });
  });

  it('plans for the next event once the previous one is done', () => {
    const first = makeEvent({ id: 'a', start: at('09:00') });
    const second = makeEvent({ id: 'b', start: at('11:00') });
    expect(planAt('09:05', [first, second])).toEqual({
      state: 'warmWhite',
      nextChangeAt: at('09:10'),
    });
    expect(planAt('09:10', [first, second])).toEqual({ state: 'none', nextChangeAt: at('10:55') });
  });

  it('ignores the order events arrive in', () => {
    const first = makeEvent({ id: 'a', start: at('09:00') });
    const second = makeEvent({ id: 'b', start: at('11:00') });
    expect(planAt('08:00', [second, first])).toEqual({ state: 'none', nextChangeAt: at('08:55') });
  });
});

describe('eventsToPlan', () => {
  it('skips events that started longer ago than the warm white window', () => {
    const longMeeting = makeEvent({ id: 'a', start: at('08:00'), end: at('12:00') });
    const next = makeEvent({ id: 'b', start: at('11:00') });
    expect(eventsToPlan([longMeeting, next], at('09:00'))).toEqual([next]);
  });

  it('keeps an event that started within the warm white window', () => {
    const justStarted = makeEvent({ id: 'a', start: at('08:55') });
    expect(eventsToPlan([justStarted], at('09:00'))).toEqual([justStarted]);
  });

  it('returns only the next event for now', () => {
    const a = makeEvent({ id: 'a', start: at('10:00') });
    const b = makeEvent({ id: 'b', start: at('10:30') });
    expect(eventsToPlan([a, b], at('09:00'))).toEqual([a]);
  });
});

import type { calendar_v3 } from 'googleapis';
import { describe, expect, it } from 'vitest';
import { GoogleCalendarSource, type ListEvents, toCalendarEvent } from './calendar.js';

const from = new Date('2026-12-11T15:00:00Z');
const to = new Date('2026-12-11T19:00:00Z');

function timed(
  id: string,
  start: string,
  end: string,
  extra: Partial<calendar_v3.Schema$Event> = {},
): calendar_v3.Schema$Event {
  return {
    id,
    summary: `Event ${id}`,
    status: 'confirmed',
    eventType: 'default',
    start: { dateTime: start },
    end: { dateTime: end },
    ...extra,
  };
}

function stubList(...pages: calendar_v3.Schema$Events[]) {
  const calls: calendar_v3.Params$Resource$Events$List[] = [];
  const listEvents: ListEvents = async (params) => {
    calls.push(params);
    return pages[calls.length - 1] ?? {};
  };
  return { listEvents, calls };
}

const failingList: ListEvents = async () => {
  throw new Error('invalid_grant');
};

describe('GoogleCalendarSource', () => {
  it('asks for single timed events of the default type on the primary calendar', async () => {
    const { listEvents, calls } = stubList({ items: [] });
    await new GoogleCalendarSource(listEvents).upcomingEvents(from, to);
    expect(calls).toEqual([
      {
        calendarId: 'primary',
        timeMin: '2026-12-11T15:00:00.000Z',
        timeMax: '2026-12-11T19:00:00.000Z',
        singleEvents: true,
        orderBy: 'startTime',
        eventTypes: ['default'],
        pageToken: undefined,
      },
    ]);
  });

  it('maps events, keeps ones in progress and returns them earliest first', async () => {
    const { listEvents } = stubList({
      items: [
        timed('later', '2026-12-11T17:00:00Z', '2026-12-11T18:00:00Z', {
          location: '  Coffee shop, 2 Main St ',
        }),
        timed('in-progress', '2026-12-11T14:30:00Z', '2026-12-11T15:30:00Z', { location: '' }),
      ],
    });
    const events = await new GoogleCalendarSource(listEvents).upcomingEvents(from, to);
    expect(events).toEqual([
      {
        id: 'in-progress',
        summary: 'Event in-progress',
        start: new Date('2026-12-11T14:30:00Z'),
        end: new Date('2026-12-11T15:30:00Z'),
        location: null,
      },
      {
        id: 'later',
        summary: 'Event later',
        start: new Date('2026-12-11T17:00:00Z'),
        end: new Date('2026-12-11T18:00:00Z'),
        location: 'Coffee shop, 2 Main St',
      },
    ]);
  });

  it('drops all-day, declined, cancelled and non-default events', async () => {
    const { listEvents } = stubList({
      items: [
        { id: 'all-day', start: { date: '2026-12-11' }, end: { date: '2026-12-12' } },
        timed('declined', '2026-12-11T16:00:00Z', '2026-12-11T17:00:00Z', {
          attendees: [
            { email: 'other@example.com', responseStatus: 'accepted' },
            { email: 'user@example.com', self: true, responseStatus: 'declined' },
          ],
        }),
        timed('cancelled', '2026-12-11T16:00:00Z', '2026-12-11T17:00:00Z', {
          status: 'cancelled',
        }),
        timed('focus', '2026-12-11T16:00:00Z', '2026-12-11T17:00:00Z', {
          eventType: 'focusTime',
        }),
        timed('kept', '2026-12-11T16:00:00Z', '2026-12-11T17:00:00Z', {
          attendees: [
            { email: 'other@example.com', responseStatus: 'declined' },
            { email: 'user@example.com', self: true, responseStatus: 'accepted' },
          ],
        }),
      ],
    });
    const events = await new GoogleCalendarSource(listEvents).upcomingEvents(from, to);
    expect(events.map((e) => e.id)).toEqual(['kept']);
  });

  it('follows page tokens until the last page', async () => {
    const { listEvents, calls } = stubList(
      {
        items: [timed('b', '2026-12-11T17:00:00Z', '2026-12-11T18:00:00Z')],
        nextPageToken: 'page-2',
      },
      { items: [timed('a', '2026-12-11T16:00:00Z', '2026-12-11T16:30:00Z')] },
    );
    const events = await new GoogleCalendarSource(listEvents).upcomingEvents(from, to);
    expect(calls.map((c) => c.pageToken)).toEqual([undefined, 'page-2']);
    expect(events.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('lets API errors reach the caller', async () => {
    await expect(new GoogleCalendarSource(failingList).upcomingEvents(from, to)).rejects.toThrow(
      'invalid_grant',
    );
  });
});

describe('toCalendarEvent', () => {
  it('treats a missing event type as default and a missing title as empty', () => {
    expect(
      toCalendarEvent({
        id: 'x',
        start: { dateTime: '2026-12-11T16:00:00-06:00' },
        end: { dateTime: '2026-12-11T17:00:00-06:00' },
      }),
    ).toEqual({
      id: 'x',
      summary: '',
      start: new Date('2026-12-11T22:00:00Z'),
      end: new Date('2026-12-11T23:00:00Z'),
      location: null,
    });
  });
});

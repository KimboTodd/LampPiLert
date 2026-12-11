import { calendar_v3 } from 'googleapis';
import type { Config } from '../config.js';
import type { CalendarEvent, CalendarSource } from '../domain.js';
import { authorizedOAuthClient } from './oauth.js';

export type ListEvents = (
  params: calendar_v3.Params$Resource$Events$List,
) => Promise<calendar_v3.Schema$Events>;

const REQUEST_TIMEOUT_MS = 15_000;

export function googleListEvents(google: Config['google']): ListEvents {
  const calendar = new calendar_v3.Calendar({ auth: authorizedOAuthClient(google) });
  return async (params) =>
    (await calendar.events.list(params, { timeout: REQUEST_TIMEOUT_MS })).data;
}

export class GoogleCalendarSource implements CalendarSource {
  constructor(private readonly listEvents: ListEvents) {}

  static fromConfig(google: Config['google']): GoogleCalendarSource {
    return new GoogleCalendarSource(googleListEvents(google));
  }

  async upcomingEvents(from: Date, to: Date): Promise<CalendarEvent[]> {
    const events: CalendarEvent[] = [];
    let pageToken: string | undefined;
    do {
      // timeMin bounds the event's end and timeMax its start, so events in progress are included.
      const page = await this.listEvents({
        calendarId: 'primary',
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
        eventTypes: ['default'],
        pageToken,
      });
      for (const item of page.items ?? []) {
        const event = toCalendarEvent(item);
        if (event && event.end > from && event.start < to) events.push(event);
      }
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);
    return events.toSorted((a, b) => a.start.getTime() - b.start.getTime());
  }
}

/** Null for anything that must never trigger the lamp (R12) or that isn't a timed event. */
export function toCalendarEvent(item: calendar_v3.Schema$Event): CalendarEvent | null {
  if (item.status === 'cancelled') return null;
  if (item.eventType && item.eventType !== 'default') return null;
  if (item.attendees?.some((a) => a.self && a.responseStatus === 'declined')) return null;
  // All-day events carry start.date instead of start.dateTime.
  const start = item.start?.dateTime;
  const end = item.end?.dateTime;
  if (!item.id || !start || !end) return null;
  return {
    id: item.id,
    summary: item.summary ?? '',
    start: new Date(start),
    end: new Date(end),
    location: item.location?.trim() || null,
  };
}

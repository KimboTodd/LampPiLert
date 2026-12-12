import { describe, expect, it, vi } from 'vitest';
import { makeEvent } from '../testing/fakes.js';
import { COMPUTE_ROUTES_URL, GoogleRoutesTravelTime, type GoogleRoutesOptions } from './routes.js';

const now = new Date('2026-12-11T15:00:00Z');
const event = makeEvent({
  id: 'dentist',
  start: new Date('2026-12-11T17:00:00Z'),
  location: '9 Tooth Ave',
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setup(
  respond: () => Response | Promise<Response>,
  options: Partial<GoogleRoutesOptions> = {},
) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => respond());
  const onError = vi.fn<NonNullable<GoogleRoutesOptions['onError']>>();
  const travel = new GoogleRoutesTravelTime({
    homeAddress: '1 Home St',
    apiKey: 'maps-key',
    fetch,
    now: () => now,
    onError,
    ...options,
  });
  const requestBody = (call = 0): unknown => {
    const body = fetch.mock.calls[call]?.[1]?.body;
    if (typeof body !== 'string') throw new Error('request had no JSON body');
    return JSON.parse(body);
  };
  return { travel, fetch, onError, requestBody };
}

describe('GoogleRoutesTravelTime', () => {
  it('asks for a traffic-aware drive from home to the event, departing at departAt', async () => {
    const { travel, fetch, requestBody } = setup(() => json({ routes: [{ duration: '1380s' }] }));
    const minutes = await travel.driveMinutes(event, new Date('2026-12-11T16:28:00Z'));

    expect(minutes).toBe(23);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(COMPUTE_ROUTES_URL);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      'X-Goog-Api-Key': 'maps-key',
      'X-Goog-FieldMask': 'routes.duration',
    });
    expect(requestBody()).toEqual({
      origin: { address: '1 Home St' },
      destination: { address: '9 Tooth Ave' },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      departureTime: '2026-12-11T16:28:00.000Z',
    });
  });

  it('departs now when departAt has already passed', async () => {
    const { travel, requestBody } = setup(() => json({ routes: [{ duration: '600s' }] }));
    await travel.driveMinutes(event, new Date('2026-12-11T14:00:00Z'));
    expect(requestBody()).not.toHaveProperty('departureTime');
  });

  it('rounds partial minutes up', async () => {
    const { travel } = setup(() => json({ routes: [{ duration: '1381s' }] }));
    expect(await travel.driveMinutes(event, now)).toBe(24);
  });

  it('resolves null without calling the API when the event has no location', async () => {
    const { travel, fetch } = setup(() => json({ routes: [{ duration: '60s' }] }));
    expect(await travel.driveMinutes({ ...event, location: null }, now)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('looks up each event once, including concurrent calls', async () => {
    const { travel, fetch } = setup(() => json({ routes: [{ duration: '1380s' }] }));
    const results = await Promise.all([
      travel.driveMinutes(event, now),
      travel.driveMinutes(event, now),
    ]);
    expect(await travel.driveMinutes(event, new Date('2026-12-11T16:00:00Z'))).toBe(23);
    expect(results).toEqual([23, 23]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('tries again on the next call after a failed lookup', async () => {
    const responses = [json({}, 503), json({ routes: [{ duration: '1380s' }] })];
    const { travel, fetch } = setup(() => responses.shift() ?? json({}, 500));
    expect(await travel.driveMinutes(event, now)).toBeNull();
    expect(await travel.driveMinutes(event, now)).toBe(23);
    expect(await travel.driveMinutes(event, now)).toBe(23);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight lookup even when it fails', async () => {
    const { travel, fetch } = setup(() => json({}, 503));
    const results = await Promise.all([
      travel.driveMinutes(event, now),
      travel.driveMinutes(event, now),
    ]);
    expect(results).toEqual([null, null]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the newer lookup when an older one for a previous location fails', async () => {
    let fail = true;
    const { travel, fetch } = setup(() =>
      fail ? json({}, 503) : json({ routes: [{ duration: '600s' }] }),
    );
    const failing = travel.driveMinutes(event, now);
    fail = false;
    const moved = { ...event, location: '10 New Pl' };
    expect(await travel.driveMinutes(moved, now)).toBe(10);
    expect(await failing).toBeNull();
    expect(await travel.driveMinutes(moved, now)).toBe(10);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('looks up again when the event location changes', async () => {
    const { travel, fetch, requestBody } = setup(() => json({ routes: [{ duration: '600s' }] }));
    await travel.driveMinutes(event, now);
    await travel.driveMinutes({ ...event, location: '10 New Pl' }, now);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(requestBody(1)).toMatchObject({ destination: { address: '10 New Pl' } });
  });

  it('looks up again when the event moves to a different time', async () => {
    const { travel, fetch } = setup(() => json({ routes: [{ duration: '600s' }] }));
    await travel.driveMinutes(event, now);
    await travel.driveMinutes({ ...event, start: new Date('2026-12-11T23:00:00Z') }, now);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an HTTP error', () => json({ error: { message: 'API key not valid' } }, 403)],
    ['no route', () => json({})],
    ['an unexpected duration', () => json({ routes: [{ duration: 'soon' }] })],
    ['a network failure', () => Promise.reject(new TypeError('fetch failed'))],
  ])('resolves null and reports %s', async (_name, respond) => {
    const { travel, onError } = setup(respond);
    await expect(travel.driveMinutes(event, now)).resolves.toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.any(Error), event);
  });

  it('still resolves null when the error reporter throws', async () => {
    const { travel } = setup(() => json({}, 500), {
      onError: () => {
        throw new Error('logger broke');
      },
    });
    await expect(travel.driveMinutes(event, now)).resolves.toBeNull();
  });
});

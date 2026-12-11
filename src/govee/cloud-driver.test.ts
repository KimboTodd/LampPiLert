import { describe, expect, it, vi } from 'vitest';
import { GREEN, RED, WARM_WHITE_K } from '../domain.js';
import { GoveeApiError, GoveeCloudDriver } from './cloud-driver.js';

const device = { apiKey: 'test-key', deviceId: 'AA:BB:CC:DD:EE:FF:00:11', sku: 'H6022' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const ok = { requestId: 'r', msg: 'success', code: 200 };

function requestId(body: unknown): unknown {
  return typeof body === 'object' && body !== null && 'requestId' in body
    ? body.requestId
    : undefined;
}

function stateResponse(capabilities: { instance: string; value: unknown }[]): Response {
  return jsonResponse({
    ...ok,
    payload: {
      sku: 'H6022',
      device: device.deviceId,
      capabilities: capabilities.map(({ instance, value }) => ({
        type: 'devices.capabilities.x',
        instance,
        state: { value },
      })),
    },
  });
}

function setup(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  const driver = new GoveeCloudDriver(device, { fetch });
  const request = (call = 0) => {
    const [url, init] = fetch.mock.calls[call] ?? [];
    const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : 'null');
    return { url, init, body };
  };
  return { fetch, driver, request };
}

describe('GoveeCloudDriver control', () => {
  it('turns the lamp on with powerSwitch 1', async () => {
    const { driver, request } = setup(jsonResponse(ok));
    await driver.turnOn();

    const { url, init, body } = request();
    expect(url).toBe('https://openapi.api.govee.com/router/api/v1/device/control');
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Govee-API-Key': 'test-key' },
    });
    expect(body).toEqual({
      requestId: expect.any(String),
      payload: {
        sku: 'H6022',
        device: 'AA:BB:CC:DD:EE:FF:00:11',
        capability: { type: 'devices.capabilities.on_off', instance: 'powerSwitch', value: 1 },
      },
    });
  });

  it.each([
    ['green', GREEN, 0x00ff00],
    ['red', RED, 0xff0000],
    ['mixed', { r: 0x12, g: 0x34, b: 0x56 }, 0x123456],
  ])('packs %s into a single colorRgb integer', async (_name, color, packed) => {
    const { driver, request } = setup(jsonResponse(ok));
    await driver.setRgb(color);
    expect(request().body).toMatchObject({
      payload: {
        capability: {
          type: 'devices.capabilities.color_setting',
          instance: 'colorRgb',
          value: packed,
        },
      },
    });
  });

  it('sets warm white through colorTemperatureK', async () => {
    const { driver, request } = setup(jsonResponse(ok));
    await driver.setColorTemp(WARM_WHITE_K);
    expect(request().body).toMatchObject({
      payload: {
        capability: {
          type: 'devices.capabilities.color_setting',
          instance: 'colorTemperatureK',
          value: 2700,
        },
      },
    });
  });

  it('uses a fresh requestId per call', async () => {
    const { driver, request } = setup(jsonResponse(ok), jsonResponse(ok));
    await driver.turnOn();
    await driver.turnOn();
    expect(requestId(request(0).body)).not.toBe(requestId(request(1).body));
  });

  it.each([
    { r: 256, g: 0, b: 0 },
    { r: 0, g: -1, b: 0 },
    { r: 0, g: 0, b: 1.5 },
  ])('rejects out-of-range color %o without calling Govee', async (color) => {
    const { driver, fetch } = setup();
    await expect(driver.setRgb(color)).rejects.toThrow(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([0, -2700, 2700.5])('rejects color temperature %d without calling Govee', async (k) => {
    const { driver, fetch } = setup();
    await expect(driver.setColorTemp(k)).rejects.toThrow(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('GoveeCloudDriver errors', () => {
  it('rejects on a non-2xx response with the status and Govee message', async () => {
    const { driver } = setup(jsonResponse({ code: 429, msg: 'too many request' }, 429));
    const error = await driver.turnOn().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoveeApiError);
    expect(error).toMatchObject({
      status: 429,
      message:
        'Govee powerSwitch for H6022 AA:BB:CC:DD:EE:FF:00:11 failed: HTTP 429 (too many request)',
    });
  });

  it('includes a non-JSON body in the error', async () => {
    const { driver } = setup(new Response('Bad Gateway', { status: 502 }));
    await expect(driver.setRgb(RED)).rejects.toThrow(/HTTP 502 \(Bad Gateway\)/);
  });

  it('rejects when a 2xx body carries a Govee error code', async () => {
    const { driver } = setup(jsonResponse({ requestId: 'r', code: 400, msg: 'device not found' }));
    const error = await driver.setColorTemp(WARM_WHITE_K).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoveeApiError);
    expect(error).toMatchObject({
      status: 400,
      message: expect.stringMatching(/Govee code 400 \(device not found\)/),
    });
  });

  it('rejects when a 2xx body is not a Govee response', async () => {
    const { driver } = setup(new Response('<html>', { status: 200 }));
    await expect(driver.turnOn()).rejects.toThrow(/Govee code missing/);
  });

  it('wraps network failures', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('fetch failed'));
    const driver = new GoveeCloudDriver(device, { fetch });
    const error = await driver.turnOn().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoveeApiError);
    expect(error).toMatchObject({
      status: null,
      message: expect.stringMatching(/fetch failed$/),
      cause: expect.any(TypeError),
    });
  });

  it('never puts the API key in error messages', async () => {
    const { driver } = setup(jsonResponse({ code: 401, msg: 'unauthorized' }, 401));
    await expect(driver.turnOn()).rejects.not.toThrow(/test-key/);
  });
});

describe('GoveeCloudDriver getState', () => {
  it('asks the state endpoint for this device', async () => {
    const { driver, request } = setup(stateResponse([]));
    await driver.getState();
    const { url, body } = request();
    expect(url).toBe('https://openapi.api.govee.com/router/api/v1/device/state');
    expect(body).toMatchObject({ payload: { sku: 'H6022', device: 'AA:BB:CC:DD:EE:FF:00:11' } });
  });

  it('maps power, color, temperature and brightness', async () => {
    const { driver } = setup(
      stateResponse([
        { instance: 'online', value: true },
        { instance: 'powerSwitch', value: 1 },
        { instance: 'brightness', value: 80 },
        { instance: 'colorRgb', value: 0x123456 },
        { instance: 'colorTemperatureK', value: 2700 },
      ]),
    );
    await expect(driver.getState()).resolves.toEqual({
      on: true,
      rgb: { r: 0x12, g: 0x34, b: 0x56 },
      colorTempK: 2700,
      brightness: 80,
    });
  });

  it('maps off, empty and missing values to off and null', async () => {
    const { driver } = setup(
      stateResponse([
        { instance: 'powerSwitch', value: 0 },
        { instance: 'colorTemperatureK', value: '' },
        { instance: 'brightness', value: '' },
      ]),
    );
    await expect(driver.getState()).resolves.toEqual({
      on: false,
      rgb: null,
      colorTempK: null,
      brightness: null,
    });
  });

  it('treats a zero color temperature as not set', async () => {
    const { driver } = setup(stateResponse([{ instance: 'colorTemperatureK', value: 0 }]));
    await expect(driver.getState()).resolves.toMatchObject({ colorTempK: null });
  });

  it('rejects when the response has no capabilities', async () => {
    const { driver } = setup(jsonResponse(ok));
    await expect(driver.getState()).rejects.toThrow(GoveeApiError);
  });

  it('rejects on Govee errors like control does', async () => {
    const { driver } = setup(jsonResponse({ code: 404, msg: 'device not found' }, 404));
    await expect(driver.getState()).rejects.toThrow(/Govee state .* HTTP 404 \(device not found\)/);
  });
});

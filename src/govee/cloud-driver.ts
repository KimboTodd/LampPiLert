import type { LampDeviceState, LampDriver, Rgb } from '../domain.js';

export const GOVEE_BASE_URL = 'https://openapi.api.govee.com';

export interface GoveeDevice {
  apiKey: string;
  deviceId: string;
  sku: string;
}

export interface GoveeCloudDriverOptions {
  fetch?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

/** A failed Govee request. `status` is the HTTP status, or Govee's body `code` on a 2xx response. */
export class GoveeApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'GoveeApiError';
  }
}

interface Capability {
  type: string;
  instance: string;
  state?: { value?: unknown };
}

interface GoveeResponse {
  code?: unknown;
  msg?: unknown;
  message?: unknown;
  payload?: { capabilities?: Capability[] };
}

/** Controls one lamp through the Govee Cloud API (v2 router endpoints). */
export class GoveeCloudDriver implements LampDriver {
  readonly #device: GoveeDevice;
  readonly #fetch: typeof fetch;
  readonly #baseUrl: string;
  readonly #timeoutMs: number;

  constructor(device: GoveeDevice, options: GoveeCloudDriverOptions = {}) {
    this.#device = device;
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#baseUrl = options.baseUrl ?? GOVEE_BASE_URL;
    this.#timeoutMs = options.timeoutMs ?? 10_000;
  }

  async turnOn(): Promise<void> {
    await this.#control('devices.capabilities.on_off', 'powerSwitch', 1);
  }

  async setRgb(color: Rgb): Promise<void> {
    for (const [channel, value] of Object.entries(color)) {
      if (!Number.isInteger(value) || value < 0 || value > 255) {
        throw new RangeError(`RGB ${channel} must be an integer 0-255, got ${value}`);
      }
    }
    const packed = (color.r << 16) | (color.g << 8) | color.b;
    await this.#control('devices.capabilities.color_setting', 'colorRgb', packed);
  }

  async setColorTemp(kelvin: number): Promise<void> {
    if (!Number.isInteger(kelvin) || kelvin <= 0) {
      throw new RangeError(`Color temperature must be a positive integer in kelvin, got ${kelvin}`);
    }
    await this.#control('devices.capabilities.color_setting', 'colorTemperatureK', kelvin);
  }

  async getState(): Promise<LampDeviceState> {
    const body = await this.#post('state', '/router/api/v1/device/state', {
      sku: this.#device.sku,
      device: this.#device.deviceId,
    });
    const capabilities = body.payload?.capabilities;
    if (!Array.isArray(capabilities)) {
      throw new GoveeApiError('Govee state response has no capabilities', null);
    }
    const value = (instance: string): unknown =>
      capabilities.find((c) => c.instance === instance)?.state?.value;

    const rgb = value('colorRgb');
    const kelvin = value('colorTemperatureK');
    const brightness = value('brightness');
    return {
      on: value('powerSwitch') === 1,
      rgb: typeof rgb === 'number' ? unpackRgb(rgb) : null,
      colorTempK: typeof kelvin === 'number' && kelvin > 0 ? kelvin : null,
      brightness: typeof brightness === 'number' ? brightness : null,
    };
  }

  async #control(type: string, instance: string, value: number): Promise<void> {
    await this.#post(instance, '/router/api/v1/device/control', {
      sku: this.#device.sku,
      device: this.#device.deviceId,
      capability: { type, instance, value },
    });
  }

  async #post(action: string, path: string, payload: object): Promise<GoveeResponse> {
    const label = `Govee ${action} for ${this.#device.sku} ${this.#device.deviceId}`;
    let response: Response;
    try {
      response = await this.#fetch(`${this.#baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Govee-API-Key': this.#device.apiKey,
        },
        body: JSON.stringify({ requestId: crypto.randomUUID(), payload }),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new GoveeApiError(`${label} failed: ${reason}`, null, { cause: error });
    }

    const text = await response.text();
    const body = parseJson(text);
    const detail = describe(body, text);

    if (!response.ok) {
      throw new GoveeApiError(
        `${label} failed: HTTP ${response.status}${detail ? ` ${detail}` : ''}`,
        response.status,
      );
    }
    if (body === null || body.code !== 200) {
      const code = typeof body?.code === 'number' ? body.code : null;
      throw new GoveeApiError(
        `${label} failed: Govee code ${code ?? 'missing'}${detail ? ` ${detail}` : ''}`,
        code,
      );
    }
    return body;
  }
}

function unpackRgb(packed: number): Rgb {
  return { r: (packed >> 16) & 0xff, g: (packed >> 8) & 0xff, b: packed & 0xff };
}

function parseJson(text: string): GoveeResponse | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

function describe(body: GoveeResponse | null, text: string): string {
  const message = body?.msg ?? body?.message;
  if (typeof message === 'string' && message) return `(${message})`;
  const trimmed = text.trim();
  return trimmed ? `(${trimmed.slice(0, 200)})` : '';
}

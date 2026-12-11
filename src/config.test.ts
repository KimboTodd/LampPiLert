import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

const fullEnv = {
  HOME_ADDRESS: '1 Home St',
  GOVEE_API_KEY: 'govee-key',
  GOVEE_DEVICE_ID: 'AA:BB',
  GOVEE_SKU: 'H6022',
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  GOOGLE_REFRESH_TOKEN: 'refresh-token',
  GOOGLE_MAPS_API_KEY: 'maps-key',
};

describe('loadConfig', () => {
  it('reads every setting from the environment', () => {
    expect(loadConfig(fullEnv)).toEqual({
      homeAddress: '1 Home St',
      govee: { apiKey: 'govee-key', deviceId: 'AA:BB', sku: 'H6022' },
      google: {
        clientId: 'client-id',
        clientSecret: 'client-secret',
        refreshToken: 'refresh-token',
        mapsApiKey: 'maps-key',
      },
    });
  });

  it('names every missing or blank variable at once', () => {
    const env = { ...fullEnv, GOVEE_API_KEY: '  ', GOOGLE_REFRESH_TOKEN: undefined };
    expect(() => loadConfig(env)).toThrow(
      expect.objectContaining({
        name: 'ConfigError',
        missing: ['GOVEE_API_KEY', 'GOOGLE_REFRESH_TOKEN'],
      }),
    );
    expect(() => loadConfig(env)).toThrow(ConfigError);
  });
});

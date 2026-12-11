export interface Config {
  homeAddress: string;
  govee: {
    apiKey: string;
    deviceId: string;
    sku: string;
  };
  google: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    mapsApiKey: string;
  };
}

export class ConfigError extends Error {
  constructor(readonly missing: string[]) {
    super(`Missing required environment variables: ${missing.join(', ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing: string[] = [];
  const read = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) {
      missing.push(name);
      return '';
    }
    return value;
  };

  const config: Config = {
    homeAddress: read('HOME_ADDRESS'),
    govee: {
      apiKey: read('GOVEE_API_KEY'),
      deviceId: read('GOVEE_DEVICE_ID'),
      sku: read('GOVEE_SKU'),
    },
    google: {
      clientId: read('GOOGLE_CLIENT_ID'),
      clientSecret: read('GOOGLE_CLIENT_SECRET'),
      refreshToken: read('GOOGLE_REFRESH_TOKEN'),
      mapsApiKey: read('GOOGLE_MAPS_API_KEY'),
    },
  };

  if (missing.length > 0) throw new ConfigError(missing);
  return config;
}

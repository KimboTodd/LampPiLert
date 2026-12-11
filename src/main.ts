import { ConfigError, loadConfig } from './config.js';
import { GoogleCalendarSource } from './google/calendar.js';
import { GoogleRoutesTravelTime } from './google/routes.js';
import { GoveeCloudDriver } from './govee/cloud-driver.js';
import { createService } from './service.js';

try {
  const config = loadConfig();
  const service = createService({
    calendar: GoogleCalendarSource.fromConfig(config.google),
    travel: new GoogleRoutesTravelTime({
      homeAddress: config.homeAddress,
      apiKey: config.google.mapsApiKey,
    }),
    lamp: new GoveeCloudDriver(config.govee),
    // Messages only: Google's errors carry the request body, refresh token included.
    logger: {
      error: (message, error) =>
        console.error(`${message}: ${error instanceof Error ? error.message : String(error)}`),
    },
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      console.log(`${signal} received; stopping`);
      service.stop();
    });
  }

  console.log('LampPiLert started; checking the calendar every 5 minutes');
  await service.start();
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exitCode = 1;
}

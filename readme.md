# LampPiLert

A lamp at home that shows when to start wrapping up and leave for the next calendar event. The plan is in [plans/](plans/README.md).

## Development

Needs Node 24.

```sh
npm install
npm test        # Vitest
npm run lint    # oxlint, type-aware, includes the TS type check
npm run format  # oxfmt
npm run build   # compiles src/ to dist/
```

Configuration comes from environment variables; see [.env.example](.env.example). Never commit real values.

## Google refresh token

The service reads the calendar with a long-lived refresh token. Get it once, on a computer with a browser (not the NAS):

1. In the Google Cloud project, create an OAuth client of type **Desktop app** (its loopback redirect accepts any local port) and enable the Calendar API.
2. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in a local `.env` (git-ignored); nothing else is needed.
3. Run:

   ```sh
   npm run build
   node --env-file=.env dist/cli/google-auth.js
   ```

4. Open the printed URL, sign in and allow read-only access to calendar events.
5. Copy the printed token into the NAS env file as `GOOGLE_REFRESH_TOKEN`. The CLI writes nothing to disk; never commit the token.

If it says Google returned no refresh token, remove the app at <https://myaccount.google.com/permissions> and run it again.

## Running on the NAS

The service runs as a Docker Compose stack. [docs/nas-setup.md](docs/nas-setup.md) covers QNAP Container Station and SSH, and where each value in `.env` comes from.

## Layout

| Path                                                  | Contents                                                                                                                     |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `src/domain.ts`                                       | Shared types and the interfaces the pieces meet at: `CalendarSource`, `TravelTimeSource`, `LampDriver`, planner input/output |
| `src/config.ts`                                       | Reads and validates env vars                                                                                                 |
| `src/testing/fakes.ts`                                | In-memory fakes of each interface for tests                                                                                  |
| `src/planner.ts`, `src/executor.ts`, `src/service.ts` | Planner, change-only executor, 5-minute loop and timers                                                                      |
| `src/google/`                                         | Calendar and Routes clients, OAuth                                                                                           |
| `src/cli/`                                            | One-time Google OAuth refresh-token CLI                                                                                      |
| `src/govee/`                                          | Govee cloud `LampDriver`                                                                                                     |
| `src/main.ts`                                         | Wires config and real clients into the service                                                                               |

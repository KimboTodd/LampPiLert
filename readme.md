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

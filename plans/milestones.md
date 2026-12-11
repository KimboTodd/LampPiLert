# Milestones: skateboard to car

Each stage is something Kim can use at home, not a part of something bigger. A stage is done when the lamp handles a real calendar event the way its "Done when" describes. Each stage builds on the previous one and is sized for one agent session and one PR. Read [requirements.md](requirements.md) and [architecture.md](architecture.md) first, and check items off here as they land.

## Skateboard: the lamp tells you when to leave
The smallest thing that does the job: the lamp changes for real events, and stays out of the way otherwise. Covers R1–R7, R9, R10, R12.

Kim provides before it can run at home: the H6022 lamp, a Govee API key, a Google Cloud project (OAuth client in Personal mode, Calendar API, Routes API key), the home address, and the NAS. The code and tests can be written against fakes before these arrive.

- [ ] TypeScript / Node 24 project with Vitest and a lint script.
- [ ] Planner: pure function from (next event, drive time, now) to `none | green | red | warmWhite` and the next change time. Tests use a fake clock and cover the 23-minute worked example and a no-location event.
- [ ] Calendar: next event on the primary calendar (`singleEvents`, `eventTypes=default`), skipping all-day, declined and cancelled events.
- [ ] Drive time: one `computeRoutes` call per event, kept in memory. If routing fails, treat the event as having no location.
- [ ] Lamp: Govee cloud driver that turns the lamp on if needed and sets RGB or warm white.
- [ ] Service: checks the calendar every 5 min and sets a timer for the next change, so the lamp is on time. Sends a command only when the state changes; never when nothing is upcoming.
- [ ] One-time CLI for the Google OAuth refresh token.
- [ ] `Dockerfile` and `docker-compose.yml` (`restart: unless-stopped`, secrets from an env file), plus NAS setup notes.

**Done when:** on the NAS, the lamp goes green, red, then warm white for a real event with a location; green then warm white for one without; and is never touched on a day with no events.

## Scooter: it handles a real day
Busy days and evenings stop surprising you. Covers R8, R11, R13.

- [ ] Planner looks at all upcoming events, not just the next one; the earlier event wins.
- [ ] Back-to-back handover: when an event starts and the next one's alert is already due, go straight to its color instead of warm white.
- [ ] Quiet hours 8 pm – 6 am: phases inside the window are skipped.
- [ ] Tests for overlapping and back-to-back events and quiet-hours edges.

**Done when:** two back-to-back events and an early-morning event on a real calendar behave as R8, R11 and R13 describe.

## Bicycle: you can trust it
It keeps working without being watched, and stops leaving the lamp warm white.

- [ ] Drive time refreshed with live traffic about 60 and 10 minutes before green.
- [ ] Retry Govee and Google calls on rate limits and server errors.
- [ ] Structured logs of every plan and lamp command.
- [ ] Read the lamp's state when an alert starts and restore it at event start, instead of warm white.

**Done when:** after an alert the lamp returns to the color it had before, and a week of real use needs no restarts.

## Motorcycle: more devices
- [ ] Configure several devices; every alert drives all of them.
- [ ] Smart plug support (on for the alert, back to its previous state after).

**Done when:** a lamp and a plug both react to the same real event.

## Car: the desk lamp
- [ ] Desk lamp driver over Bluetooth or Matter, not dependent on Google Home.
- [ ] Runs on whatever host can reach the desk lamp.

**Done when:** the desk lamp and the living-room lamp alert together for a real event.

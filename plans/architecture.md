# Architecture

```mermaid
flowchart LR
  subgraph NAS["Home NAS (Docker)"]
    L[Check every 5 min<br/>+ exact timers] --> C[Calendar client]
    L --> T[Travel client]
    L --> P[Planner<br/>pure function]
    P --> X[Executor<br/>sends only on change]
    X --> D[LampDriver interface]
  end
  C -->|events.list primary,<br/>eventTypes=default| GC[(Google Calendar API)]
  T -->|computeRoutes<br/>TRAFFIC_AWARE| GR[(Google Routes API)]
  D -->|GoveeCloudDriver| GV[(Govee Cloud API)] --> LAMP[Govee H6022]
```

One small, always-on service. No database and no inbound ports. Every 5 minutes it refreshes the calendar and re-plans; it then sets in-process timers for the exact times of the next green/red/warm-white changes, so the lamp is on time even though it only checks every 5 minutes.

| Component | Responsibility |
|---|---|
| **Config** | Env vars: home address, time zone, quiet hours, Govee API key + device ID/SKU, Google OAuth client + refresh token, Google Maps API key. |
| **Calendar client** | On each 5-min check: next ~4 h of the primary calendar (`singleEvents=true`, `orderBy=startTime`, `eventTypes=default`). Drops all-day events, declined events and cancelled events. |
| **Travel client** | Drive time from home to the event's `location`, traffic-aware, `departureTime` = estimated leave time. Cached per event; refreshed ~60 min before and ~10 min before green. If routing fails, fall back to the no-location rule (green at start − 5) and try again on the next 5-min check; only successful answers are cached. |
| **Planner** (pure, unit-tested) | Inputs: events, drive times, now, quiet hours. Output: the desired lamp state right now: `none`, `green`, `red` or `warmWhite`. Applies the timing rules, earliest-event priority and quiet hours. |
| **Executor** | Fires on the scheduled timers (and on each 5-min check as a safety net). Compares desired vs last-sent state; only sends a command when it changes (turn on if needed, then set color). `none` never sends anything, except that an alert whose event is deleted, declined or moved later ends with warm white. A restart mid-event leaves the lamp alone. Retries on Govee 429/5xx. |
| **LampDriver interface** | `turnOn`, `setRgb`, `setColorTemp`, `getState`. v1: `GoveeCloudDriver`. Later: `MatterDriver`, `GoveeBleDriver` (desk lamp) without touching the planner. |
| **State** | In memory only. On restart the planner recomputes from the calendar, so nothing is lost. |

**Timeline per event** (`warmWhite` is sent once at event start; the planner holds it for 10 minutes so a late timer or check still sends it, then returns to `none`):

| Phase | Located event | No location |
|---|---|---|
| Green | start − drive − 2 − 7 | start − 5 |
| Red | start − drive − 2 − 2 | — |
| Warm white (once) | start | start |

**Earliest-event priority:** while event A's alert runs, later events are ignored. At A's start, if event B's alert window is already open, skip warm white and go straight to B's current phase; otherwise send warm white.

**Auth and secrets**
- Google: an OAuth client in **Personal mode** (single account; avoids the 7-day refresh-token expiry that "Testing" apps get). Scope `calendar.events.readonly`, the narrowest that still lists events (narrowed from `calendar.readonly`). The client type is **Desktop app**, because the one-time refresh-token CLI uses Google's loopback redirect with PKCE; it runs on a computer with a browser, not the NAS, and prints the token instead of saving it.
- Google Maps: an API key restricted to the Routes API, with a daily quota cap and a budget alert so a leaked key can't run up a bill.
- Govee: API key from the Govee Home app.
- All stored as env vars on the NAS; never committed. Logs carry error messages only, never error objects, because Google's errors include the request body with the refresh token.

**Security posture**
- *Exposure:* nothing listens on the network. The container publishes no ports and makes only outbound HTTPS calls to Google and Govee. The token CLI's loopback server binds `127.0.0.1` on a random port, accepts one request carrying its random state, and exits; it never runs on the NAS.
- *Container:* non-root, `read_only`, all capabilities dropped, `no-new-privileges`, production dependencies only. Base image and CI actions are pinned by digest/SHA and kept current by Dependabot; CI's token is read-only.
- *NAS:* SSH and the admin UI reachable from the LAN only, no port forwarding or UPnP, and `.env` in an admin-only share left out of cloud sync. QNAPs exposed to the internet are a common ransomware target, and the NAS is the biggest risk in this design.
- *Accepted risks:* the Govee key can control every device on the account and Govee can't narrow it; NAS admins can read the secrets with `docker inspect`; a compromised dependency could reach the home LAN, limited by the container settings above. Master is what the NAS builds, so it should be branch-protected.

**Cost:** Govee API free; Routes "Pro" SKU free up to 5,000 requests/month (expected use ~100–300/month); Calendar API free.

**Stack:** TypeScript 7 on Node 24 with npm (matches price-watch-mcp and kimblog), `googleapis` client, Vitest, type-aware oxlint and oxfmt, packaged as a `node:24-alpine` Docker image run with `docker compose` (`restart: unless-stopped`).

# Research: integrations

## Controlling a Govee lamp
Note: a lamp being in Google Home does **not** require us to control it *through* Google Home. Govee lamps can be controlled directly while staying in Google Home.

| Path | How it works | Needs | Pros | Cons |
|---|---|---|---|---|
| **A. Govee Cloud API (v2)** | REST `POST https://openapi.api.govee.com/router/api/v1/device/control` with header `Govee-API-Key`; capabilities `on_off/powerSwitch`, `color_setting/colorRgb`, `color_setting/colorTemperatureK` (2000–9000K). `.../device/state` reads current power/color/brightness. | Govee Home app account, free API key (requested in the app), lamp on Wi-Fi and listed by `GET /router/api/v1/user/devices`. | Simplest; works from anywhere (cloud job or home device); state read makes "revert" possible without a DB (hold state in memory during the alert). | Depends on Govee cloud; rate limits 120 control/min/device (Govee's docs, Dec 2026), 10k req/day (ample here); not every SKU is supported — verify with the device list. |
| **B. Govee LAN API** | Local UDP: discover via multicast `239.255.255.250:4001`, replies on `4002`, commands to device `4003`. | "LAN Control" toggle enabled per device in Govee app; supported model; always-on host on the home network. | No cloud, low latency. | Must run at home; multicast often flaky on home routers; model-dependent. |
| **C. Matter (local)** | Share the lamp from Google Home to a second Matter controller (multi-admin, e.g. python-matter-server / Home Assistant) and send standard OnOff / ColorControl / LevelControl commands. | Matter-certified lamp (many Govee lamps are, e.g. Table Lamp 2 / Classic / Wallwash); always-on host at home. | Vendor-neutral; same code works for the future desk lamp if it's Matter. | Most setup; must run at home; commissioning step. |
| **D. Google Home – Home APIs** | Kotlin (Android) / Swift (iOS) SDKs: device control + Automation API. | A mobile app we build; Google Home Developer Console project. | Official, local Matter control. | Mobile-app only (no server SDK); automations can't trigger off calendar + drive time. |
| **E. Google Home – Home MCP server** | Remote MCP endpoint `https://home.googleapis.com/mcp` (tools: `list_home_resources`, `list_home_states`, `run_home_actions`). | **Early Access** approval, Google Cloud project + OAuth, **Google Home Premium Advanced** subscription. | Controls anything in Google Home from a backend. | Early access, paid subscription, aimed at AI agents; riskier dependency. |
| **F. Google Home routines / script editor** | YAML automations with `time.schedule` starters. | Google Home app. | No code. | Fixed times only — can't compute from calendar/drive time. Not viable alone. |

**Decision for v1:** Path **A (Govee Cloud API)**. Fewest moving parts, no home hardware required, and the state endpoint keeps the "revert" upgrade cheap. Keep **C (Matter)** as the long-term path for the desk lamp and vendor independence.

## Calendar, travel time and the future desk lamp
| Need | Option | Notes |
|---|---|---|
| Calendar | Google Calendar API `events.list` | OAuth; filter `eventTypes=default` (drops focus time, out-of-office, working location, birthdays); Google Tasks/reminders aren't returned as events. Check `location` field. |
| Drive time | Google Routes API `computeRoutes` with `TRAFFIC_AWARE` | Pro SKU, 5,000 free requests/month. Recompute periodically as the event approaches (e.g. 60 min and ~10 min before green). |
| Desk lamp (later) | Govee BLE (unofficial, reverse-engineered: 20-byte packets, `0x33` command prefix, XOR checksum, write char `…2b11`) or a Matter lamp | BLE needs a host physically near the lamp; Matter is cleaner if the lamp supports it. |

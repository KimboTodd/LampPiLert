# Requirements

## Goal
A lamp at home that tells the user, at a glance, when to start wrapping up and leave for their next calendar event.

## Requirements
Stages are defined in [milestones.md](milestones.md).

| # | Requirement | Stage |
|---|---|---|
| R1 | Read the user's calendar and find the next upcoming **event** (reminders/tasks excluded). | Skateboard |
| R2 | If the event has a location: drive time from home (traffic-aware) + 2 min buffer = **leave time** offset. | Skateboard |
| R3 | Green at **leave time − 7 min**. | Skateboard |
| R4 | Red at **leave time − 2 min**. | Skateboard |
| R5 | No location: green at **start − 5 min**, no red. | Skateboard |
| R6 | At event start: set lamp to **warm white**. | Skateboard |
| R7 | No upcoming event → send **no commands**; normal Google Home schedules stay in control. | Skateboard |
| R8 | Overlapping alerts: **earlier event wins**. | Scooter |
| R9 | Home address is configuration (provided later). | Skateboard |
| R10 | If the lamp is off when an alert starts, turn it on. | Skateboard |
| R11 | Quiet hours 8:00 pm – 6:00 am local time: no commands. A phase inside quiet hours is skipped; later phases outside it still fire. | Scooter |
| R12 | All-day events, declined events and cancelled events never trigger the lamp. | Skateboard |
| R13 | When the earlier event starts and the next event's alert window is already open, go straight to that alert's phase instead of warm white. | Scooter |

Worked example — event 10:00, 23 min drive: leave 9:35, red 9:33 (T−27), green 9:28 (T−32), warm white 10:00.

## Decisions
| Topic | Decision |
|---|---|
| Lamp | **Govee Table Lamp 2 (H6022)**: Matter-certified (Matter over Wi-Fi), RGB + warm white, on Govee's LAN list. Cloud API support is confirmed after purchase via `GET /router/api/v1/user/devices`. |
| Lamp control | Govee Cloud API. |
| Calendar | Primary Google Calendar only. |
| Lamp off at alert start | Turn it on. |
| Quiet hours | 8:00 pm – 6:00 am local time: no commands. A phase that falls inside quiet hours is skipped (e.g. an early event's green at 5:50 am is skipped; red at 6:01 am still fires). |
| Hosting | Docker container on the home NAS (confirmed it runs containers; AWS credits as fallback). |

## Wanted later
| Want | Stage |
|---|---|
| Revert the lamp to its pre-alert state instead of warm white. | Bicycle |
| Smart plugs and more than one lamp. | Motorcycle |
| Desk lamp without Google Home (Bluetooth or Matter). | Car |

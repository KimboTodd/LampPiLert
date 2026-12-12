# Running LampPiLert on the QNAP NAS

LampPiLert runs as one Docker container on the NAS. It only makes outbound HTTPS calls (Google and Govee), exposes no ports and keeps no data on disk. Secrets live in a `.env` file next to `docker-compose.yml` on the NAS and are never committed.

Menu names and locations below are from QTS 5 with Container Station 3. Older or newer QTS / Container Station versions may name or place things differently; where a step depends on the version, it says so.

## Before you start: keep the NAS on the home network

LampPiLert needs no inbound access, and neither does anything in this guide. Recommended NAS settings:

- **SSH and the QTS admin UI reachable from the home network only**, with no router port forwarding to the NAS.
- **No automatic port forwarding:** in the myQNAPcloud app, turn off **Auto Router Configuration** (UPnP port forwarding), and turn off UPnP on the router. The myQNAPcloud menu names depend on the QTS version.
- **SSH off when not in use:** turn it off again after setup (step 1 says where) and back on for updates.
- QTS and Container Station kept up to date.

## 1. Prepare the NAS

1. Install **Container Station** from the App Center and open it once so it finishes setting up Docker.
2. For the command-line steps, enable SSH: **Control Panel → Network & File Services → Telnet / SSH → Allow SSH connection** (the exact location depends on the QTS version). By default only administrators can log in over SSH.
3. Pick a shared folder for the app, for example `/share/Container/lamppilert` (the rest of this guide calls it `$APP_DIR`). `$APP_DIR` will hold `.env`, so:
   - use a share that only administrators can access, not one shared with other users over SMB/AFP/NFS;
   - exclude it from cloud sync and backup jobs (Hybrid Backup Sync, Qsync or any third-party sync), or encrypt those backups.

## 2. Get the code onto the NAS

Either:

- **Download:** on GitHub, **Code → Download ZIP** for `master`, then upload and extract it into `$APP_DIR` with File Station, or
- **Clone over SSH** (QTS doesn't ship `git`, so this runs it in a throwaway container):

  ```sh
  cd /share/Container
  docker run --rm -v "$PWD":/git alpine/git clone https://github.com/KimboTodd/LampPiLert.git lamppilert
  ```

`$APP_DIR` should now contain `Dockerfile`, `docker-compose.yml` and `.env.example`.

## 3. Fill in `.env`

```sh
cd "$APP_DIR"
cp .env.example .env
chmod 600 .env
vi .env
```

(Or copy `.env.example` to `.env` in File Station and edit it from your computer. Keep the name exactly `.env`, and run `chmod 600 .env` over SSH afterwards so only its owner can read it.)

| Variable                                   | Where it comes from                                                                                                                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOME_ADDRESS`                             | The full home street address, written the way Google Maps would find it. Drive times start here.                                                                                                                                                     |
| `TZ`                                       | Your IANA time zone, e.g. `America/Chicago`.                                                                                                                                                                                                         |
| `GOVEE_API_KEY`                            | Govee Home app → **Profile → Settings (gear) → Apply for API Key**. Govee emails the key. **Generating a new key immediately disables every older key on the account**, so only do this once and update `.env` right away if you ever regenerate it. |
| `GOVEE_DEVICE_ID`, `GOVEE_SKU`             | From Govee's device list; see below.                                                                                                                                                                                                                 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The OAuth client in your Google Cloud project (**APIs & Services → Credentials**), set up as described in [plans/architecture.md](../plans/architecture.md). The CLI asks only for `calendar.events.readonly`.                                       |
| `GOOGLE_REFRESH_TOKEN`                     | Run the repo's one-time Google OAuth CLI with the client ID and secret above, on any computer with a browser, and paste the refresh token it prints.                                                                                                 |
| `GOOGLE_MAPS_API_KEY`                      | Same Google Cloud project: **APIs & Services → Credentials → Create credentials → API key**, then restrict it to the **Routes API** and limit its usage (below).                                                                                     |

### Limiting Maps API usage

The API restriction sets which API the key can call; a quota and a budget keep its usage in line with what LampPiLert needs. In the same Google Cloud project:

- **Set a daily quota for the Routes API** (**APIs & Services → Routes API → Quotas**; the exact page and quota names change over time). LampPiLert makes a handful of route requests a day, so around 100 requests per day leaves plenty of headroom. Requests over the quota are refused.
- **Add a billing budget with alerts** (**Billing → Budgets & alerts**), for example a small monthly amount with alerts at 50%, 90% and 100%. Budgets only send alerts; the quota is what caps usage.

If an alert fires unexpectedly, replace the key.

### Finding the Govee device ID and SKU

Once the lamp is set up in the Govee Home app and on Wi-Fi, ask Govee which devices your key can control. This works from the NAS over SSH or from any computer with `curl` 7.55 or newer. `read -s` keeps the key out of your shell history, and passing the header on stdin (`-H @-`) keeps it out of the process list where other users on the machine could see it:

```sh
read -rs GOVEE_API_KEY
printf 'Govee-API-Key: %s\n' "$GOVEE_API_KEY" |
  curl -s -H @- https://openapi.api.govee.com/router/api/v1/user/devices
unset GOVEE_API_KEY
```

In the JSON, find the entry with `"sku": "H6022"`:

- `device` (looks like `AA:BB:CC:DD:EE:FF:00:11`) → `GOVEE_DEVICE_ID`
- `sku` → `GOVEE_SKU`

Also check that its `capabilities` include `powerSwitch`, `colorRgb` and `colorTemperatureK`, and that the `colorTemperatureK` range includes 2700 (the warm white the lamp is set to). **If the lamp isn't in the list or is missing one of these, the cloud API can't drive it; stop here, because the lamp-control decision in the plan needs revisiting.**

## 4. Build and start

### Option A: `docker compose` over SSH

```sh
cd "$APP_DIR"
docker compose up -d --build
docker compose ps
docker compose logs -f     # Ctrl-C stops following, not the container
```

Container Station's Docker provides the `docker` command once you're logged in over SSH. Older Container Station releases ship the standalone `docker-compose` instead of the `docker compose` plugin; if `docker compose` isn't recognised, use `docker-compose` with the same arguments.

The container shows up in Container Station's container list either way, where you can see its status and logs.

### Option B: Container Station Applications

1. Container Station → **Applications → Create** (called "Create Application" in Container Station 2).
2. Name it `lamppilert` and paste the contents of `docker-compose.yml`, changing the two relative paths to absolute paths in `$APP_DIR`, because the application's working folder is managed by Container Station rather than being `$APP_DIR`:

   ```yaml
   build: /share/Container/lamppilert
   env_file: /share/Container/lamppilert/.env
   ```

3. Create/deploy it.

Whether Applications can build images from a `build:` path depends on the Container Station version. If it rejects `build:`, build the image once over SSH (`cd "$APP_DIR" && docker compose build`), then remove the `build:` line and keep `image: lamppilert:latest`.

## 5. Check it's running

- `docker compose ps` (or Container Station) shows the container as running, not restarting.
- The logs show no `Missing required environment variables` error. If they do, it names the variables to add to `.env`.
- Govee errors in the logs include the HTTP status and Govee's message, e.g. `HTTP 401` for a wrong or revoked API key, `device not found` for a wrong device ID or SKU.

`restart: unless-stopped` brings the container back after crashes and NAS reboots, unless you stopped it yourself.

## 6. Update to a new version

Option A:

```sh
cd "$APP_DIR"
docker run --rm -v "$PWD":/git -w /git alpine/git pull    # or extract a fresh ZIP over the folder, keeping .env
docker compose up -d --build
docker image prune -f     # removes the old, now-unused image
```

Option B: update the files in `$APP_DIR` the same way, then rebuild and redeploy the application from Container Station (the button name depends on the Container Station version). If you build over SSH (see Option B above), run `docker compose build` first.

## 7. Change a setting

Edit `.env`, then recreate the container so it picks up the new values:

```sh
cd "$APP_DIR"
docker compose up -d --force-recreate
```

In Container Station, redeploy the application instead.

## 8. Stop

```sh
cd "$APP_DIR"
docker compose down
```

Or stop the application/container in Container Station. It stays stopped across NAS reboots until you start it again.

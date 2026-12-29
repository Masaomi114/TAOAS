# Demo setup on a fresh Windows computer

How to prepare a Windows computer (for example the classroom presentation laptop)
to demo TAOAS. Path A runs the published **TAOAS v1.1.0** standalone release zip
and needs nothing installed (recommended for quick standalone demos). Path B runs
the repository from source against **Oracle 11g** (`TAOAS_DEV`).

## A. Windows app from the release (standalone)

1. Open the GitHub release **TAOAS v1.1.0** and download
   **`TAOAS-v1.1.0-windows-x64.zip`** from its Assets.
2. Right-click the zip, choose **Extract All...**, and extract it somewhere
   permanent, for example `C:\TAOAS`. Do not run it from inside the zip.
3. Open the extracted `TAOAS` folder and double-click **`TAOAS.exe`**.
   - If Windows shows **"Windows protected your PC"**: click **More info**,
     then **Run anyway**. (The standalone executable is not code-signed.)
   - A **DeepSeek API Setup** dialog opens first so you can paste (or review)
     your DeepSeek API key, model and reasoning effort, then click **Save &
     Start TAOAS** — or click **Skip (Start without AI)** to run manual planning
     without AI.
   - A console window opens with the `TAOAS v1.1.0` banner (installing the 20
     preset Malaysia Travel Moments stories on the first start), and the
     browser opens the app at `http://127.0.0.1:8000` (or the next free port).
   - Closing the console window stops TAOAS.
4. **Optional, demo trips:** close TAOAS, then in File Explorer click the
   address bar of the `TAOAS` folder, type `cmd` and press Enter. In the
   Command Prompt run:

   ```bat
   TAOAS.exe --seed-demo
   ```

   This adds George Town (Penang) to Langkawi in 3 days (3 days, 2
   travellers, MYR 1,500, nature / local food / culture), an Ipoh day trip
   and two days in Melaka, then starts TAOAS. Dates are counted from today,
   so run it again on the demo day to move them (it does not create
   duplicates).
5. **Switch to live external data sources (optional):** in the app, sign in as
   `test@taoas.local` / `123456`, open the account menu (top right), choose
   **Data Sources**, and set **Weather** and **Places** (geocoding) to
   **Open-Meteo**, and **News** to **GDELT DOC API** or **U.S. Department of
   State Advisories** (all free and keyless). Press **Test connection** on each.
   When active, `/destination` consultations and saved-trip analyses use real
   Open-Meteo forecasts / seasonal climate normals and dated news/advisories
   with provenance (`Unavailable` when unconfigured—never fake stub weather).
6. Open a trip (or register a normal account on `/register` and create a new
   Malaysian trip) and verify all four sections (**Destination**, **Budget**,
   **Itinerary**, **Journal**) plus **Travel Moments** (`/moments`).

Data is stored in `%LOCALAPPDATA%\TAOAS` (`taoas.db`, `.env`, `logs\`). To
start over, close TAOAS and run `TAOAS.exe --reset-data`, then type `YES`
(after confirmation, this removes the entire local `%LOCALAPPDATA%\TAOAS`
directory including database, `.env` settings, saved API keys, encryption key,
and logs; back up the directory before running it — normal demos do not require
`--reset-data`).

## B. From source (developers)

Source development uses Oracle 11g, a compatible Oracle Client, Python and
Node.js. Clone the development branch:

```powershell
git clone --branch dev https://github.com/Masaomi114/TAOAS.git
cd TAOAS
```

Follow the [backend setup guide](../backend/README.md) to install dependencies,
inspect the Oracle connection and prepare `TAOAS_DEV` (and the separate
`TAOAS_TEST` for acceptance). Install the frontend packages with `npm ci` in
`frontend/`. Do not overwrite an existing `.env` or use the example SQLite
URL as the development database.

From the repository root, run:

```powershell
.\start-dev.cmd
```

It prompts for the development password, migrates Oracle, installs the 20
preset Travel Moments stories if not already present, starts both services
and opens <http://localhost:5173>. Ctrl+C stops both services.

Sign in on `/login` as `test@taoas.local` (password `123456`, or one of the
team admin accounts in [README.md](../README.md#temporary-authentication)).
For demo trips, use the backend guide's `scripts.oracle_setup seed` flow in a
second terminal with the same Client configuration; it explicitly targets
`TAOAS_DEV` without a reset and assigns the three demo trips to
`test@taoas.local` (ID 1). Refresh the trips list afterwards.

To demo live integrations on `dev`:
- Open **Data Sources** (account menu → Data Sources; requires an admin
  account such as `test@taoas.local`) and switch **Weather** and **Places** to
  **Open-Meteo**, **News** to **GDELT DOC API** or **U.S. Department of State
  Advisories** (all keyless), and optionally **Routes** to
  **openrouteservice** (with an API key).
- Set `DEEPSEEK_API_KEY` in `backend/.env` (and restart the backend) to enable
  the `/destination` AI travel consultant, factor weight suggestions and
  journal AI captions.

The release launcher in path A has a separate local data directory and defaults
to SQLite. It is retained for the historical demo and is not the Oracle
feature-development or acceptance environment.

## If the network blocks outside services

Some campus or venue networks block Open-Meteo or news endpoints. Signs:
**Test connection** fails, and weather/news fields honestly report `Unavailable`.

1. Open **Data Sources** and switch **Weather** and **Places** back to
   **Mock data**. The change applies at once, without restarting.
2. Everything else keeps working; mock data is clearly labelled with its
   source, so the demo stays honest.
3. If possible, try a phone hotspot and switch back to Open-Meteo.

## Pre-demo checklist (one day before)

- [ ] The demo computer has the latest release zip extracted (check the
      version in the account menu: `"TAOAS v1.1.0"`), or `start-dev.cmd`
      connected to Oracle 11g `TAOAS_DEV` at head `0013_itinerary_custom_places`.
- [ ] `TAOAS.exe` starts with a double-click; SmartScreen was already
      accepted once ("More info", "Run anyway"), and the DeepSeek API key is
      saved (or skipped cleanly for offline manual demo).
- [ ] If using demo trips, run `TAOAS.exe --seed-demo` (or `oracle_setup seed`
      on demo-only data) on the demo day so trip dates sit inside the 14-day
      forecast window.
- [ ] Data Sources: Weather and Places set to Open-Meteo, **Test connection**
      succeeds on the demo network (or switched back to Mock data).
- [ ] A normal user account can create or open a Malaysian trip and walk
      through **Destination**, **Budget** (estimate + Expense Ledger),
      **Itinerary** (3-day Kanban board + custom places + locks), **Journal** (3-day overview +
      posts), and **Travel Moments** (`/moments`).
- [ ] Light and dark mode both look crisp (account menu → Appearance; prefer
      Light mode if the classroom projector washes out dark surfaces).
- [ ] Desktop navigation rail switches cleanly across Destination, Budget,
      Itinerary and Journal at `1366×768` / `1920×1080` (including Windows
      `125%` DPI scaling) with no horizontal scrollbar.
- [ ] The browser's zoom and the screen resolution suit the projector.
- [ ] Power settings: the laptop does not sleep during the demo.
- [ ] Backup: the zip on a USB stick, and a few screenshots in case the
      computer fails.

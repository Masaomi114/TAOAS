# Demo setup on a fresh Windows computer

How to prepare a Windows computer (for example the demo laptop) to show
TAOAS. Path A runs the historical **v0.1.0 EA** release zip (no login prompt,
all four module tabs on stub data) and needs nothing installed. Path B runs
the current `dev` branch from source (real sign-in, Oracle 11g, complete
itinerary and journal modules, and AI destination consultation).

## A. Windows app from the release (recommended)

1. Open the GitHub release **v0.1.0 EA (Early Access)** and download
   **`TAOAS-v0.1.0-ea-windows-x64.zip`** from its Assets.
2. Right-click the zip, choose **Extract All...**, and extract it somewhere
   permanent, for example `C:\TAOAS`. Do not run it from inside the zip.
3. Open the extracted `TAOAS` folder and double-click **`TAOAS.exe`**.
   - If Windows shows **"Windows protected your PC"**: click **More info**,
     then **Run anyway**. (The app is not code-signed yet.)
   - A console window opens with the TAOAS banner, and the browser opens
     the app at `http://127.0.0.1:8000`. If port 8000 is busy, the next
     free port is used; the banner shows the address.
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
5. **Switch to real weather and places:** in the app, open the account menu
   (top right), choose **Data Sources**, and set **Weather** and **Places**
   (geocoding) to **Open-Meteo**. Press **Test connection** on each; both
   should report success. Open-Meteo is free and needs no API key. This tests
   the integration provider; the destination page still displays fixed stub
   weather until its service is connected to that provider.
6. Open the Langkawi trip and check that its pages load.

Data is stored in `%LOCALAPPDATA%\TAOAS` (`taoas.db`, `.env`, `logs\`). To
start over, close TAOAS and run `TAOAS.exe --reset-data`, then type `YES`.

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

It prompts for the development password, migrates Oracle, starts both services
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

Some campus or venue networks block Open-Meteo. Signs: **Test connection**
fails. The current fixed-weather destination stub does not reflect provider
failures; use the connection-test result to check connectivity.

1. Open **Data Sources** and switch **Weather** and **Places** back to
   **Mock data**. The change applies at once, without restarting.
2. Everything else keeps working; mock data is clearly labelled with its
   source, so the demo stays honest.
3. If possible, try a phone hotspot and switch back to Open-Meteo.

## Pre-demo checklist (one day before)

- [ ] The demo computer has the latest release zip extracted (check the
      version in the account menu: "TAOAS v0.1.0 EA").
- [ ] `TAOAS.exe` starts with a double-click; SmartScreen was already
      accepted once ("More info", "Run anyway").
- [ ] Run `TAOAS.exe --seed-demo` on the demo day, or the day before, so
      the trip dates are inside the 14-day weather window.
- [ ] Data Sources: Weather and Places set to Open-Meteo, **Test connection**
      succeeds on the demo network (or both switched to Mock data).
- [ ] The Langkawi trip opens and each tab (Destination, Budget, Itinerary,
      Journal) loads.
- [ ] Light and dark mode both look right (account menu, Appearance).
- [ ] Once the Material 3 navigation is released: in a narrow window the
      trip's four modules switch from the bottom navigation bar, and in a
      wide window from the navigation rail on the left.
- [ ] The browser's zoom and the screen resolution suit the projector.
- [ ] Power settings: the laptop does not sleep during the demo.
- [ ] Backup: the zip on a USB stick, and a few screenshots in case the
      computer fails.

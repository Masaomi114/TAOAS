TAOAS {DISPLAY_VERSION} - Travel All-in-One Assistant System
=====================================================================

START
  1. Unzip this whole file first (right-click the zip > "Extract All...").
     Do not run TAOAS.exe from inside the zip.
  2. Open the TAOAS folder and double-click TAOAS.exe.
  3. A DeepSeek API setup window opens first so you can enter (or review)
     your DeepSeek API key, model and reasoning effort, then click
     "Save & Start TAOAS" — or click "Skip (Start without AI)" to run without AI.
  4. A console window opens and your browser shows TAOAS.
     If the browser does not open, copy the address shown in the window
     (for example http://127.0.0.1:8000) into your browser.
  5. To stop TAOAS, close the console window.

  No Python, Node.js or Git is needed.

SIGN IN
  On the sign-in page, use the built-in demo and admin account:
    Email:     test@taoas.local
    Password:  123456
  (This account owns the --seed-demo trips and can change Data Sources.)
  You can also create your own account on the register page; each account
  sees only its own trips.

"WINDOWS PROTECTED YOUR PC"
  This standalone build is not code-signed, so Windows SmartScreen may warn you
  the first time. Click "More info", then "Run anyway".

WHERE YOUR DATA IS STORED
  %LOCALAPPDATA%\TAOAS   (paste this into the File Explorer address bar)
    taoas.db   your trips and settings
    .env       settings for this computer, including its own encryption key
    logs\      log files (useful when reporting a problem)
  Deleting or replacing the TAOAS program folder does not delete this data.

DEMO DATA
  20 preset Malaysia Travel Moments stories are installed automatically on the
  first start (open /moments to browse them).
  To also add three demo trips (Penang to Langkawi, Ipoh, Melaka), open a
  Command Prompt in the TAOAS folder and run:
    TAOAS.exe --seed-demo
  Running it again does not create duplicates.

START OVER (RESET)
  Close TAOAS, open a Command Prompt in the TAOAS folder and run:
    TAOAS.exe --reset-data
  Type YES to confirm. After confirmation, this deletes the entire local TAOAS
  data folder (%LOCALAPPDATA%\TAOAS), including its default SQLite database,
  settings (.env), saved API keys, encryption key and logs. Back up the folder
  before use. It does not delete an external Oracle database configured
  separately.

OTHER OPTIONS
  TAOAS.exe --skip-setup    start directly using the saved .env (no setup dialog)
  TAOAS.exe --setup-only    open the DeepSeek API setup dialog, save, then exit
  TAOAS.exe --no-browser    start without opening the browser (also skips setup)
  TAOAS.exe --port 8080     use another port (the next free one is used
                            automatically if 8000 is busy)
  TAOAS.exe --help          list all options

TAOAS {DISPLAY_VERSION} includes the unified Desktop Material Design 3 interface across all
four Malaysia travel planning modules: Destination consultation, Malaysia
catalogue & multi-destination comparisons (M1); persisted transport &
accommodation budget snapshots, category budgets & Expense Ledger (M2);
435-attraction day-by-day Kanban itinerary scheduling, custom places, SDG 12
reminders & conflict replanning (M3); and 3-day trip overview, stop-linked journaling, 5-version AI
caption history with multi-step Undo, public Travel Moments community &
revocable trip albums (M4). AI features use the DeepSeek API key entered in the
startup dialog (stored locally in %LOCALAPPDATA%\TAOAS\.env); road travel times
accept an openrouteservice key on Data Sources.

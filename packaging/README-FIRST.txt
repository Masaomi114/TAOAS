TAOAS {DISPLAY_VERSION} - Travel All-in-One Assistant System
=====================================================================

START
  1. Unzip this whole file first (right-click the zip > "Extract All...").
     Do not run TAOAS.exe from inside the zip.
  2. Open the TAOAS folder and double-click TAOAS.exe.
  3. A black window opens and then your browser shows TAOAS.
     If the browser does not open, copy the address shown in the window
     (for example http://127.0.0.1:8000) into your browser.
  4. To stop TAOAS, close the black window.

  No Python, Node.js or Git is needed.

"WINDOWS PROTECTED YOUR PC"
  This early version is not signed, so Windows SmartScreen may warn you the
  first time. Click "More info", then "Run anyway".

WHERE YOUR DATA IS STORED
  %LOCALAPPDATA%\TAOAS   (paste this into the File Explorer address bar)
    taoas.db   your trips and settings
    .env       settings for this computer, including its own encryption key
    logs\      log files (useful when reporting a problem)
  Deleting or replacing the TAOAS program folder does not delete this data.

DEMO DATA
  To add three demo trips (Penang to Langkawi, Ipoh, Melaka), open a
  Command Prompt in the TAOAS folder and run:
    TAOAS.exe --seed-demo
  Running it again does not create duplicates.

START OVER (RESET)
  Close TAOAS, open a Command Prompt in the TAOAS folder and run:
    TAOAS.exe --reset-data
  Type YES to confirm. This deletes the local TAOAS data folder, including
  its default SQLite trips and settings. It does not delete an external
  Oracle database configured separately.

OTHER OPTIONS
  TAOAS.exe --no-browser    start without opening the browser
  TAOAS.exe --port 8080     use another port (the next free one is used
                            automatically if 8000 is busy)
  TAOAS.exe --help          list all options

SIGN IN
  Sign in with the demo account test@taoas.local (password 123456), or
  register your own account on the sign-in page.

This is a beta release: itinerary and journal are complete, destination
analysis is partly real, and budget still shows sample prices. AI features
need a DeepSeek API key: add DEEPSEEK_API_KEY=<your key> to the .env file
in %LOCALAPPDATA%\TAOAS and start TAOAS again.

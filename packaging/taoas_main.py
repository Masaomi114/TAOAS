"""Entry point of TAOAS.exe: starts backend/app/launcher.py.

PyInstaller runs this file when the app starts. All the real work is in
app.launcher, which can also be run from source with: python -m app.launcher
"""

import sys

from app.launcher import main

if __name__ == "__main__":
    # Show each message at once, in order, even when the output goes to a file,
    # and never crash on a character the console cannot show (for example in a
    # user name inside the data folder path).
    for stream in (sys.stdout, sys.stderr):
        if stream is not None and hasattr(stream, "reconfigure"):
            stream.reconfigure(line_buffering=True, errors="replace")
    sys.exit(main())

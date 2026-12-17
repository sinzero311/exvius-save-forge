#!/bin/sh
# Run Exvius Save Forge from source on Linux/macOS (needs Python 3.10+ and Chrome/Edge/Chromium or any browser).
cd "$(dirname "$0")" && exec python3 -m exvius_editor "$@"

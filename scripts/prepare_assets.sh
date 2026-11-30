#!/usr/bin/env bash
# Sync web app + API content into Android assets (single source of truth at repo root)
set -euo pipefail
cd "$(dirname "$0")/.."
ASSETS="android/app/src/main/assets"
rm -rf "$ASSETS"
mkdir -p "$ASSETS/content"
# web app
cp -r web/. "$ASSETS/"
# API content consumed at runtime (bundled offline fallback)
cp content/pyq.json content/current-affairs.json "$ASSETS/content/"
echo "Assets prepared in $ASSETS"
find "$ASSETS" -type f | sort | sed 's/^/  /'

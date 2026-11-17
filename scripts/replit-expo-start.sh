#!/usr/bin/env bash
set -euo pipefail

cd /home/runner/workspace/rork-2026-main/expo

export EXPO_PUBLIC_RORK_API_BASE_URL="${EXPO_PUBLIC_RORK_API_BASE_URL:-https://${REPLIT_DEV_DOMAIN}:8000}"
export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-${EXPO_PUBLIC_RORK_API_BASE_URL}}"

echo "Installing rork expo dependencies..."
npm install --prefer-offline 2>/dev/null || npm install

echo "Starting Expo web on port 5000..."
npx expo start --web --port 5000 --host lan

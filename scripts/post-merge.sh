#!/usr/bin/env bash
set -euo pipefail

cd /home/runner/workspace

echo "Installing dependencies..."
pnpm install --frozen-lockfile

echo "Generating Prisma client..."
pnpm --filter @kurdlove/api db:generate || echo "db:generate failed, continuing..."

echo "Building API..."
pnpm --filter @kurdlove/api build

echo "Post-merge setup complete."

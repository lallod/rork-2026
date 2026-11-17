#!/usr/bin/env bash
set -euo pipefail

cd /home/runner/workspace

echo "Installing dependencies..."
pnpm install --frozen-lockfile

echo "Generating Prisma client..."
pnpm --filter @kurdlove/api db:generate

echo "Pushing database schema..."
pnpm --filter @kurdlove/api db:push || echo "DB push failed, continuing..."

echo "Building API..."
pnpm --filter @kurdlove/api build

echo "Starting API on port 8000..."
pnpm --filter @kurdlove/api start

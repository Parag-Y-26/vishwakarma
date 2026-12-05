#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/deepseek-ai/deepseek-harness.git"
PINNED_SHA="da0d9842537f4ce472691d53ad9467eaa5a0b0a8"
TARGET_DIR="harness"

if [ ! -d "$TARGET_DIR/.git" ]; then
  echo "Cloning DeepSeek Harness into $TARGET_DIR..."
  git clone "$REPO_URL" "$TARGET_DIR"
fi

cd "$TARGET_DIR"
git fetch origin
git checkout "$PINNED_SHA"

echo "Installing and building pinned DeepSeek Harness ($PINNED_SHA)..."
pnpm install
pnpm run build

echo "DeepSeek Harness ready. Launch with: cd harness && pnpm dsh web"

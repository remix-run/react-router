#!/usr/bin/env bash

# Installs dependencies with the given React version in place of the catalog's
# react, react-dom, react-server-dom-webpack and react-test-renderer. The
# catalog pins the oldest React we support, so CI uses this to also test the
# latest. It rewrites pnpm-workspace.yaml and pnpm-lock.yaml, so only run it in
# CI or revert them afterwards.
#
#   scripts/use-react-version.sh 19.3.1

set -euo pipefail

version="${1:?usage: scripts/use-react-version.sh <version>}"
packages=(react react-dom react-server-dom-webpack react-test-renderer)

if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "Expected an exact version such as 19.3.1, got $version" >&2
  exit 1
fi

for pkg in "${packages[@]}"; do
  if ! grep -q "^  $pkg: " pnpm-workspace.yaml; then
    echo "$pkg is missing from the pnpm-workspace.yaml catalog" >&2
    exit 1
  fi
done

pattern=$(IFS='|'; echo "${packages[*]}")
PATTERN="$pattern" VERSION="$version" perl -pi -e \
  's/^  ($ENV{PATTERN}): .*/  $1: $ENV{VERSION}/' pnpm-workspace.yaml

pnpm install --no-frozen-lockfile --prefer-offline

# Every copy of each package in the lockfile must be the requested version
for pkg in "${packages[@]}"; do
  resolved=$(grep -oE "^  '?$pkg@[^(:']+" pnpm-lock.yaml | sort -u | sed -E "s/^  '?//")
  if [ "$resolved" != "$pkg@$version" ]; then
    echo "Expected only $pkg@$version, the lockfile has: ${resolved//$'\n'/ }" >&2
    exit 1
  fi
done

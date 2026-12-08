#!/usr/bin/env bash

# Installs dependencies with the given React version in place of the catalog's
# react, react-dom and react-server-dom-webpack. The catalog pins the oldest
# React we support, so CI uses this to also test the latest. It rewrites
# pnpm-workspace.yaml and pnpm-lock.yaml, so only run it in CI or revert them
# afterwards.
#
#   scripts/use-react-version.sh 19.3.1

set -euo pipefail

version="${1:?usage: scripts/use-react-version.sh <version>}"
packages=(react react-dom react-server-dom-webpack)

for pkg in "${packages[@]}"; do
  if ! grep -q "^  $pkg: " pnpm-workspace.yaml; then
    echo "$pkg is missing from the pnpm-workspace.yaml catalog" >&2
    exit 1
  fi
  perl -pi -e "s/^  \Q$pkg\E: .*/  $pkg: $version/" pnpm-workspace.yaml
done

pnpm install --no-frozen-lockfile

for pkg in "${packages[@]}"; do
  installed=$(cd integration && node -p "require('$pkg/package.json').version")
  if [ "$installed" != "$version" ]; then
    echo "Expected $pkg@$version, installed $installed" >&2
    exit 1
  fi
done

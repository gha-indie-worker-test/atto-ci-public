#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v rustc >/dev/null
rustc --version
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
for model in region_lifetime multi_operation combined_retention borrowed_ordering; do
  rustc --edition=2021 --test "$model.rs" -o "$tmp/$model"
  "$tmp/$model"
done
echo "HOST_REFERENCE_ONLY: guest qualification remains NOT_EXECUTED"

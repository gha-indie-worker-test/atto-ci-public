#!/bin/sh
# Cargo runner for macOS; see .cargo/config.toml.
# Resolves TMPDIR to its physical path, then runs the requested program.
set -eu
TMPDIR="$(cd "${TMPDIR:-/tmp}" && pwd -P)/"
export TMPDIR
exec "$@"

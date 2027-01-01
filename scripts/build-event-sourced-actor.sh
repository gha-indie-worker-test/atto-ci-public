#!/usr/bin/env bash
# Compile one event-sourced durable actor ahead of time into an object file for the C++
# runtime in atto-source.llvm (docs/EVENT_SOURCED_ACTORS_V1.md). It contains no .NET runtime.
#
# ORESNET may name a built oresnet.dll or oresnet; otherwise it is built here.
set -euo pipefail
[[ $# -eq 2 ]] || { echo 'usage: bash scripts/build-event-sourced-actor.sh ACTOR.atto OUTPUT.o' >&2; exit 2; }
root="$(cd "$(dirname "$0")/.." && pwd -P)"
source=$1 output=$2
. "$root/scripts/native-image-tools.sh"

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
"${oresnet[@]}" emit-event-sourced-actor-v1 "$source" --out "$work/Actor.cs" --program "$work/program.c" >&2

cd "$work"
native_object
target=()
[[ $rid == osx-* ]] && target=(-mmacosx-version-min=12.0) # as the native compiler does
cc -O2 -fPIC ${target[@]+"${target[@]}"} -c runtime-stubs.c program.c
# One object whose only visible name is the program.
program=atto_event_sourced_program_v1
if [[ $rid == osx-* ]]; then
  ld -r -exported_symbol "_$program" -o actor.o image.o runtime-stubs.o program.o
else
  ld -r -o actor.o image.o runtime-stubs.o program.o
  objcopy --keep-global-symbol="$program" actor.o
fi
# Anything imported would mean that a runtime or library came in.
imports="$(nm -u actor.o)"
[[ -z "$imports" ]] || { printf 'the actor imports symbols:\n%s\n' "$imports" >&2; exit 1; }
cd "$OLDPWD"
cp "$work/actor.o" "$output"

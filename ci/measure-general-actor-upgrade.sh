#!/usr/bin/env bash
# Measures how long a live general actor keeps a message waiting while it gets new code.
# usage: measure-general-actor-upgrade.sh [ROUNDS]
# See Pause.cs in verification/Ores.Net.ActorUpgradeProbe.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
fixtures=verification/fixtures/general-actor-upgrade-v1
dotnet build compiler/Ores.Net.Compiler -c Release -o "$work/compiler" --nologo -v q > "$work/log" || { cat "$work/log" >&2; exit 1; }
dotnet build verification/Ores.Net.ActorUpgradeProbe -c Release -o "$work/probe" --nologo -v q > "$work/log" || { cat "$work/log" >&2; exit 1; }
# The title makes the state large and is not printed. Every label message doubles it.
quiet=(-e '/val title = self/d' -e 's/"v1 " + title + " "/"v1 "/' -e 's/set s\.title <- text;/set s.title <- s.title + s.title;/')
mkdir -p "$work/source/store" "$work/source/same" "$work/source/other"
sed "${quiet[@]}" "$fixtures/store-v1.atto" > "$work/source/store/program.atto"
sed 's/"v1 "/"v2 "/' "$work/source/store/program.atto" > "$work/source/same/program.atto"
# The block copies the title and makes the other fields anew.
sed -e '/val label = self/d' -e 's/"v2 " + label + " "/"v2 "/' "$fixtures/store-v2.atto" > "$work/source/other/program.atto"
pids=()
for name in store same other; do
  sh scripts/compile-shared-program.sh "$work/compiler" "$work/probe" "$work/source/$name/program.atto" "$work/$name" > "$work/$name.log" 2>&1 & pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid" || { cat "$work"/*.log >&2; exit 1; }; done
dotnet "$work/probe/Ores.Net.ActorUpgradeProbe.dll" pause "$work" "${1:-300}"

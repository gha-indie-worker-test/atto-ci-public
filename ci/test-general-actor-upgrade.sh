#!/usr/bin/env bash
# Compile several versions of the programs in
# verification/fixtures/general-actor-upgrade-v1 and switch live actors between them.
set -euo pipefail
cd "$(dirname "$0")/.."
work="${1:-$(mktemp -d)}"
mkdir -p "$work"
fixtures=verification/fixtures/general-actor-upgrade-v1
dotnet build compiler/Ores.Net.Compiler -c Release -o "$work/compiler" --nologo -v q
dotnet build verification/Ores.Net.ActorUpgradeProbe -c Release -o "$work/probe" --nologo -v q

build() { # NAME FIXTURE [SED...]
  local name=$1 source=$fixtures/$2.atto expression
  shift 2
  mkdir -p "$work/source/$name"
  cp "$source" "$work/source/$name/program.atto"
  for expression in "$@"; do
    sed "$expression" "$work/source/$name/program.atto" > "$work/source/$name/next"
    # A replacement that finds nothing would test the wrong program.
    if cmp -s "$work/source/$name/next" "$work/source/$name/program.atto"; then echo "$name: no change by $expression" >&2; return 1; fi
    mv "$work/source/$name/next" "$work/source/$name/program.atto"
  done
  sh scripts/compile-shared-program.sh "$work/compiler" "$work/probe" "$work/source/$name/program.atto" "$work/$name" > "$work/$name.log" 2>&1 ||
    { cat "$work/$name.log" >&2; return 1; }
}
pids=()
start() { build "$@" & pids+=($!); if ((${#pids[@]} % 4 == 0)); then wait "${pids[@]: -4}"; fi; }
label='let String label = "v1";'
start store1 store-v1
start store2 store-v2
start relay1 relay 's/VERSION/v1/'
start relay2 relay 's/VERSION/v2/'
start counter counter
start counter-more counter "s/$label/let int extra = 40; &/" 's/println("one " + label + " " + to_string(count))/println("one " + label + " " + to_string(count) + " " + to_string(self.handle_state(critical-write |s| -> { set s.extra <- s.extra + 1; return s.extra; })))/'
start counter-message counter 's/ActorMail<int>/ActorMail<String>/' 's/val by = mail.value;/val by = 1;/' 's/counter.send(1)/counter.send("x")/'
start counter-init counter 's/init(int first)/init(int first, bool again)/' 's/Counter(5)/Counter(5, true)/'
start counter-serial counter 's/define actor/define serial actor/'
start counter-retyped counter "s/$label/let int label = 1;/" 's/+ label +/+ to_string(label) +/'
start counter-renamed counter 's/label/title/g'
start counter-wrong-block counter 's/label/title/g' 's/  init(int first)/  upgrade from (int count, String name) as |old, s| -> { s.title = old.name; }\n&/'
start counter-started counter "s/$label/& let int extra = 1;/" 's/set s.count <- first;/& set s.extra <- 2;/'
level='define enum Level { Low, High { size: int } }'
match='match level over on Level.Low -> "low", on Level.High { size } -> "high" + to_string(size) end'
set='set s.count <- s.count + by;'
start level1 counter "s/^define actor Counter/$level\n&/" "s/$label/let Level level = Level.Low;/" "s/$set/& set s.level <- Level.High { size: s.count };/" 's/val label = .*/val level = self.handle_state(critical-read |s| -> s.level);/' "s/+ label +/+ ($match) +/"
start level-inplace counter "s/^define actor Counter/define enum Level { Low, Mid, High { size: int } }\n&/" "s/$label/let Level level = Level.Low;/" 's/val label = .*/val level = self.handle_state(critical-read |s| -> s.level);/' 's/+ label +/+ (match level over on Level.Low -> "low", on Level.Mid -> "mid", on Level.High { size } -> "high" + to_string(size) end) +/'
# The old enum stays as it was, and the block converts to a new one.
start level2 counter "s/^define actor Counter/$level\ndefine enum Height { Flat, Peak { size: int, rest: int } }\n&/" "s/$label/let Height height = Height.Flat;/" 's/  init(int first)/  upgrade from (int count, Level level) as |old, s| -> { s.height = match old.level over on Level.Low -> Height.Flat, on Level.High { size } -> Height.Peak { size: size, rest: 0 } end; }\n&/' 's/val label = .*/val height = self.handle_state(critical-read |s| -> s.height);/' 's/"one " + label +/"two " + (match height over on Height.Flat -> "flat", on Height.Peak { size, rest } -> "peak" + to_string(size) + "\/" + to_string(rest) end) +/'
for pid in "${pids[@]}"; do wait "$pid"; done
dotnet "$work/probe/Ores.Net.ActorUpgradeProbe.dll" "$work"

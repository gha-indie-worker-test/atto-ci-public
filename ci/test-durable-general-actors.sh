#!/usr/bin/env bash
# Saved general actors: compile the versions of ledger.atto, gauge.atto, shelf.atto and notes.atto, run the checks on
# the CLR, and with `native` also as a NativeAOT program.
#
#   ci/test-durable-general-actors.sh [KILLS] [native]
set -euo pipefail
cd "$(dirname "$0")/.."
kills=${1:-20} native=${2:-}
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
fixtures=verification/fixtures/durable-general-actors-v1
program=verification/Ores.Net.DurableGeneralActors
oresnet=${ORESNET:-}
if [ -z "$oresnet" ]; then
  dotnet build compiler/Ores.Net.Compiler -c Release -o "$work/compiler" --nologo -v q
  oresnet=$work/compiler/oresnet.dll
fi
mkdir "$work/ledgers" "$work/source"

compile() { # NAME [SED]...: fails if an expression changes nothing
  local name=$1 fixture=ledger.atto file expression
  shift
  case "$name" in Gauge*) fixture=gauge.atto ;; Shelf*) fixture=shelf.atto ;; Notes*) fixture=notes.atto ;; Echo) fixture=echo.atto ;; esac
  file=$work/source/$name/$fixture
  mkdir "$work/source/$name"
  cp "$fixtures/$fixture" "$file"
  for expression in "$@"; do
    sed "$expression" "$file" > "$file.next"
    if cmp -s "$file" "$file.next"; then echo "$name: no change by $expression" >&2; return 1; fi
    mv "$file.next" "$file"
  done
  dotnet "$oresnet" emit-owned-nominal-modules-csharp "$file" --root "${file%/*}" --out "$work/source/$name/out.cs" > "$work/source/$name/log" 2>&1
}
version() { # NAME [SED]...: each gets a namespace of its own, so that one program can hold them all
  compile "$@" || { cat "$work/source/$1/log" >&2; return 1; }
  sed "s/Oreslang\.Generated/Ledger$1/g" "$work/source/$1/out.cs" > "$work/ledgers/$1.g.cs"
}
reject() { # CODE NAME [SED]...
  local code=$1 name=$2
  shift
  if compile "$@"; then echo "$name was accepted" >&2; return 1; fi
  grep -q "$code" "$work/source/$name/log" || { cat "$work/source/$name/log" >&2; return 1; }
}

renamed=('s/s\.log/s.history/g; s/String log/String history/' 's/s\.count/s.total/g; s/int count/int total/' 's/let bool odd = false;/& let String tag = "v2";/')
up='upgrade from (String log, int count, bool odd) as |old, s| -> { s.history = old.log; s.total = old.count; s.odd = old.odd; }'
down='downgrade to (String log, int count, bool odd) as |cur, s| -> { s.log = cur.history; s.count = cur.total; s.odd = cur.odd; drop! cur.tag; }'
version V1
version Declared 's/define actor Ledger/define durable actor Ledger/'
version Echo
version DeclaredSerial 's/define actor Ledger/define serial durable actor Ledger/'
version V2 "${renamed[@]}" "s/^  on_start/  $up $down &/"
version OneWay "${renamed[@]}" "s/^  on_start/  $up &/"
version Fails "${renamed[@]}" "s/^  on_start/  ${up/= old.count/= Integer.div_trunc(old.count, old.count - 3)} $down &/"
version Numbers 's/ActorMail<String>/ActorMail<int>/; s/val text = mail.value/val text = to_string(mail.value)/'
version Mixed 's/ActorMail<String>/ActorMail<int | bool | String>/; s/val text = mail.value;/let String text = ""; do match mail.value over is int as n -> { set text <- to_string(n); } is bool as b -> { set text <- to_string(b); } is String as t -> { set text <- t; } end/'
version Init 's/^  on_start/  init(int first): void using state.write { self.handle_state(critical-write |s| -> { set s.count <- first; }); }\n&/'
version StartFails 's/set s.log <- s.log + "start,";/set s.count <- Integer.div_trunc(s.count, s.count);/'
version GaugeV1
version GaugeMore 's/let Level level = Level.Low;/& let int extra = 1;/'
version GaugeChanged 's/loud: bool } }/loud: bool }, Top }/' 's/on Level.Low -> 0,/& on Level.Top -> 0,/' 's/on Level.Low -> {.*}/& on Level.Top -> { self.send("top"); }/'
# Another enum, which the old one is converted to and back.
cases() { echo "s.level = match $1.level over on $2.Low -> $3.Low, on $2.High { by, unit } -> $3.High { by: by $4, unit: unit }, on $2.Named { text, loud } -> $3.Named { text: text, loud: loud }$5 end;"; }
version GaugeTone 's/Level/Tone/g' 's/loud: bool } }/loud: bool }, Silent }/' 's/on Tone.Low -> 0,/& on Tone.Silent -> 0,/' 's/on Tone.Low -> {.*}/& on Tone.Silent -> { self.send("silent"); }/' \
  's/^define enum Tone.*/& define enum Level { Low, High { by: int, unit: Unit }, Named { text: String, loud: bool } }/' \
  "s/^  receive/  upgrade from (Unit unit, Level level) as |old, s| -> { $(cases old Level Tone '+ 10' '') } downgrade to (Unit unit, Level level) as |cur, s| -> { $(cases cur Tone Level '- 10' ', on Tone.Silent -> Level.Low') } &/"
version ShelfV1
version ShelfMore 's/let InvertedArray.*/& let int extra = 1;/'
version ShelfRow 's/pub let bool even;/pub let bool odd;/; s/self\.even/self.odd/; s/row\.even/row.odd/'
version ShelfUnit 's/Meter, Foot }/Meter, Foot, Inch }/'
version NotesV1
version NotesMore 's/let InvertedArray.*/& let int extra = 1;/'
version NotesRow 's/pub let double price;/pub let double cost;/; s/self\.price/self.cost/; s/item\.price/item.cost/'
reject ACTOR Spawned 's/^pub fnc main.*/pub susp fnc main(): int { val ledger = await spawn Ledger(); return 0; }/'
declared='s/define actor Ledger/define durable actor Ledger/'
reject E_PERSISTENCE_IO DurableSpawned "$declared" 's/^pub fnc main.*/pub susp fnc main(): int { val ledger = await spawn Ledger(); return 0; }/'
reject E_ACTOR_PERSISTENCE_MODIFIER Both 's/define actor Ledger/define persistent durable actor Ledger/'
reject E_ACTOR_PERSISTENCE_MODIFIER Twice 's/define actor Ledger/define durable serial durable actor Ledger/'
reject 'not supported yet' Persistent 's/define actor Ledger/define persistent actor Ledger/'
reject E_ACTOR_PERSISTENCE_MODIFIER DurableClass 's/^pub fnc main/define durable class Cart as end\n&/'
reject E_DURABLE_HOOK_OVERRIDE Hook "$declared" 's/^  on_start/  susp fnc save_state(int snapshot): int { return snapshot; }\n&/'
reject E_NON_PERSISTABLE_STATE Reference "$declared" 's/^    let int count = 0;/&\n    let ActorRef<Ledger> other;/'
reject 'needs a state block' Stateless "$declared" '/^  state {/,/^  }/d' '/^  on_start/,/^  }/d' '/^    self.handle_state(critical-write/,/^    });/d' '/handle_state/d' 's/ using state.read, state.write//'
reject ACTOR Started 's/"start,"; });/& self.send("started");/'
reject EFFECT Guarded 's/set s.odd <- not s.odd;/& self.send(1);/'
reject TYPE Option 's/self.send(self.handle_state(critical-read |s| -> s.odd));/self.send(Some(1));/'

dotnet build "$program" -c Release -p:Ledgers="$work/ledgers" -o "$work/clr" --nologo -v q
dotnet "$work/clr/Ores.Net.DurableGeneralActors.dll" "$kills"
[ "$native" = native ] || exit 0
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) rid=osx-arm64 ;;
  Darwin-x86_64) rid=osx-x64 ;;
  Linux-x86_64) rid=linux-x64 ;;
  Linux-aarch64) rid=linux-arm64 ;;
  *) echo "unsupported system $(uname -sm)" >&2; exit 2 ;;
esac
dotnet publish "$program" -c Release -r "$rid" -p:PublishAot=true -p:Ledgers="$work/ledgers" -o "$work/native" --nologo -v q
"$work/native/Ores.Net.DurableGeneralActors" "$kills"

#!/usr/bin/env bash
# Run the shared tests for event-sourced durable actors with actors that oresnet compiled.
# "host" runs the storage tests in .NET programs, and "async" those of the service that does
# not block, also its transactions. "native", "async-native" and "async-power" use programs
# compiled with NativeAOT.
# LLVM is a checkout of atto-source.llvm at the commit in
# verification/fixtures/event-sourced-actor-v1/SOURCE. Needs Linux or macOS, clang, SQLite and
# Node 24. ORESNET may name a built oresnet.dll; otherwise it is built here.
#
# compare needs ATTO_LLVM, a built atto-llvm. power and async-power need root. nodes and
# nodes-native run the service on five nodes, and need cargo, protoc and EVENTLOG, a checkout
# of atto-eventlog.rs at the commit in EVENTLOG_SOURCE next to SOURCE.
set -euo pipefail
usage='usage: bash ci/test-event-sourced-actors.sh LLVM storage|syntax|service|compare|power|host|native|async|async-native|async-power|nodes|nodes-native'
[[ $# -eq 2 ]] || { echo "$usage" >&2; exit 2; }
llvm="$(cd "$1" && pwd -P)" part=$2
root="$(cd "$(dirname "$0")/.." && pwd -P)"
fixtures="$root/verification/fixtures/event-sourced-actor-v1"
for name in syntax.json bank_account.atto publishing_account.atto; do
  cmp "$fixtures/$name" "$llvm/tests/fixtures/event-sourced-actor-v1/$name"
done

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
if [[ -z "${ORESNET:-}" ]]; then
  dotnet build "$root/compiler/Ores.Net.Compiler" -c Release -o "$work/compiler" --nologo -v q
  ORESNET="$work/compiler/oresnet.dll"
fi
export ORESNET ATTO_ACTOR_OUTPUT=.o
# The tests start a compiler with these options.
cat >"$work/compiler.sh" <<SH
#!/usr/bin/env bash
[[ \$1 == --event-sourced-actor-v1 && \$3 == -o ]] || exit 2
exec bash "$root/scripts/build-event-sourced-actor.sh" "\$2" "\$4"
SH
chmod +x "$work/compiler.sh"

if [[ $part == nodes* ]]; then
  EVENTLOG="$(cd "${EVENTLOG:?a checkout of atto-eventlog.rs}" && pwd -P)"
  export EVENTLOG
else
  unset EVENTLOG
fi
if [[ $part == host || $part == native || $part == async* || $part == nodes* ]]; then
  # The runtime with the faults that the tests order.
  mkdir "$work/library"
  TEST_LIBRARY=1 bash "$root/scripts/build-event-sourced-runtime.sh" "$llvm" "$work/library"
  probe="$root/verification/Ores.Net.EventSourcedProbe"
  options=(-c Release --nologo -v q)
  build=(build "${options[@]}" -p:PublishAot=false)
  if [[ $part == *native || $part == async-power ]]; then
    . "$root/scripts/native-image-tools.sh"
    build=(publish "${options[@]}" -r "$rid")
  fi
  source=Program.cs
  [[ $part != async* && $part != nodes* ]] || source=Service.cs
  # Once for the parts that all programs share.
  dotnet build "$root/runtime/Ores.Net.Runtime" "${options[@]}" -o "$work/runtime" >&2
  dotnet "${build[@]}" "$probe" -o "$work/shared" >&2
  export PROBE_SOURCE="$source"
  cat >"$work/host.sh" <<SH
#!/usr/bin/env bash
# ACTOR.atto OUTPUT : writes a program that runs the actor
set -euo pipefail
out="\$2.d"
mkdir "\$out"
dotnet "$ORESNET" emit-event-sourced-actor-v1 "\$1" --out "\$out/Actor.g.cs"
name="\$(sed -n 's/^public static unsafe class //p' "\$out/Actor.g.cs")" # The only public class.
dotnet ${build[@]} --no-restore "$probe" -p:ActorDirectory="\$out" -p:ActorName="\$name" -p:Source="\$PROBE_SOURCE" \
  -p:RuntimeLibrary="$work/runtime/Ores.Net.Runtime.dll" -o "\$out/bin" >&2
cp "$work/library"/* "\$out/bin/"
ln -s "\$out/bin/Ores.Net.EventSourcedProbe" "\$2"
SH
  chmod +x "$work/host.sh"
  if [[ $part == async* ]]; then export ES_SERVICE_HOST="$work/host.sh"; else export ES_HOST="$work/host.sh"; fi
fi

cd "$llvm"
case $part in
  nodes | nodes-native)
    bash "$work/host.sh" tests/fixtures/event-sourced-actor-v1/publishing_account.atto "$work/host"
    cd "$EVENTLOG/capi"
    # Four checks are only for a file.
    ATTO_ACTOR_HOST="$work/host" ATTO_ACTOR_CHECKS=10 cargo test --locked --test actors -- --nocapture
    ;;
  host | native) ATTO_LLVM="$work/compiler.sh" node --test tests/event_sourced_actor_v1.test.mjs ;;
  storage) ATTO_LLVM="$work/compiler.sh" node --test tests/event_sourced_actor_v1.test.mjs ;;
  syntax)
    ATTO_LLVM="$work/compiler.sh" node --test tests/event_sourced_actor_v1_syntax.test.mjs
    mkdir "$work/types"
    node "$root/ci/event-sourced-types.mjs" "$ORESNET" "$work/types"
    ;;
  async | async-native)
    node --test tests/event_sourced_service_v1.test.mjs
    PROBE_SOURCE=Transactions.cs bash "$work/host.sh" tests/fixtures/event-sourced-actor-v1/bank_account.atto "$work/transactions"
    HOST="$work/transactions" LLVM="$llvm" node --test "$root/ci/event-sourced-transactions.mjs"
    ;;
  async-power) node tests/event_sourced_service_v1_power_cut.mjs 40 ;;
  service) ATTO_LLVM="$work/compiler.sh" node --test tests/event_sourced_service_v1.test.mjs ;;
  power) ATTO_LLVM="$work/compiler.sh" node tests/event_sourced_service_v1_power_cut.mjs 40 ;;
  compare) ATTO_OTHER="$work/compiler.sh" node --test tests/event_sourced_two_compilers.test.mjs ;;
  *) echo "$usage" >&2; exit 2 ;;
esac

#!/usr/bin/env bash
# Build native actor images from .atto and upgrade live actors with them, on the
# CLR and in a NativeAOT program, which has no JIT. Needs Linux or macOS.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$root"
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) rid=osx-arm64 ;;
  Darwin-x86_64) rid=osx-x64 ;;
  Linux-x86_64) rid=linux-x64 ;;
  Linux-aarch64) rid=linux-arm64 ;;
  *) echo "unsupported system $(uname -sm)" >&2; exit 2 ;;
esac
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
probe=verification/Ores.Net.ActorImageProbe
fixtures=verification/fixtures/actor-upgrade-v1
migrations=verification/fixtures/actor-migration-v1

# One after the other: both write the runtime library's build output.
dotnet publish "$probe" -c Release -r "$rid" -o "$work/native" --nologo -v q
dotnet build "$probe" -c Release -r "$rid" -p:PublishAot=false -o "$work/clr" --nologo -v q
dotnet build compiler/Ores.Net.Compiler -c Release -o "$work/compiler" --nologo -v q
export ORESNET="$work/compiler/oresnet.dll"
[[ -f "$ORESNET" ]] || ORESNET="$work/compiler/Ores.Net.Compiler.dll"

images="$work/images"
mkdir "$images" "$work/again"
sed 's/= 5;/= 9223372036854775807;/' "$fixtures/counter-v1.atto" >"$work/max.atto"
build() { bash scripts/build-actor-image.sh "$@" >/dev/null; }
pids=()
build "$fixtures/counter-v1.atto" "$images/v1" & pids+=($!)
build "$fixtures/counter-v2.atto" "$images/v2" --upgrade-from "$fixtures/counter-v1.atto" & pids+=($!)
build "$fixtures/counter-v3.atto" "$images/v3" --upgrade-from "$fixtures/counter-v2.atto" & pids+=($!)
build "$work/max.atto" "$images/max" & pids+=($!)
build "$fixtures/counter-v1.atto" "$work/again/other-name" & pids+=($!)
build "$migrations/v1.atto" "$images/m1" & pids+=($!)
build "$migrations/v2.atto" "$images/m2" --upgrade-from "$migrations/v1.atto" & pids+=($!)
build "$migrations/v3-one-way.atto" "$images/m3" --upgrade-from "$migrations/v1.atto" & pids+=($!)
build "$migrations/v5-on-start.atto" "$images/m5" --upgrade-from "$migrations/v2.atto" & pids+=($!)
build verification/fixtures/actor-image-v1/arithmetic.atto "$images/arithmetic" & pids+=($!)
for pid in "${pids[@]}"; do wait "$pid"; done
cmp "$images/v1" "$work/again/other-name" # the same source gives the same bytes
if build "$fixtures/counter-v1.atto" "$images/dropped" --upgrade-from "$fixtures/counter-v2.atto" 2>"$work/refusal"; then
  echo 'an image that drops a state field was built' >&2; exit 1
fi
grep -q "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'steps'" "$work/refusal"

# Files the loader must refuse.
fake() { # NAME LINE...
  local name=$1 text
  shift
  text="$(printf '%s\\n' "$@")"
  cc -shared -fPIC -x c - -o "$images/$name" <<C
#include <stdint.h>
const char *atto_net_actor_image_describe_v1(int64_t *n) { static const char s[] = "${text%\\n}"; *n = sizeof s - 1; return s; }
int atto_net_actor_image_receive_v1(void) { return 1; }
int atto_net_actor_image_migrate_v1(void) { return 1; }
C
}
state='atto.actor.state.v1|Counter|0:count:int:mut|'
fake newer atto.net.actor.image.v2 "$state" 5 count protocol control
fake bad-default atto.net.actor.image.v1 "$state" true count protocol control
fake bad-block atto.net.actor.image.v1 "$state" 5 count protocol control 'upgrade|old|other'
echo 'int unused;' | cc -shared -fPIC -x c - -o "$images/empty-library"
echo 'not a library' >"$images/text"
head -c 1000 "$images/v1" >"$images/cut"
head -c 16777217 /dev/zero >"$images/large"

"$work/native/Ores.Net.ActorImageProbe" "$images" native &
native=$!
"$work/clr/Ores.Net.ActorImageProbe" "$images" clr
wait "$native"

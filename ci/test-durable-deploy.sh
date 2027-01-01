#!/usr/bin/env bash
# Change the code of saved actors under load with native images, on the CLR and
# in a NativeAOT program. Uses the real atto-deploy if ATTO_DEPLOY names it.
# Needs Linux or macOS.
set -euo pipefail
cd "$(dirname "$0")/.."
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) rid=osx-arm64 ;;
  Darwin-x86_64) rid=osx-x64 ;;
  Linux-x86_64) rid=linux-x64 ;;
  Linux-aarch64) rid=linux-arm64 ;;
  *) echo "unsupported system $(uname -sm)" >&2; exit 2 ;;
esac
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
program=verification/Ores.Net.DurableKeyedActors
versions=verification/fixtures/actor-migration-v1

dotnet restore verification/Ores.Net.ActorImageProbe -r "$rid" -v q # has the native compiler of build-actor-image.sh
# One after the other: both write the runtime library's build output.
dotnet publish "$program" -c Release -r "$rid" -p:PublishAot=true -o "$work/native" --nologo -v q
dotnet build "$program" -c Release -r "$rid" -o "$work/clr" --nologo -v q
dotnet build compiler/Ores.Net.Compiler -c Release -o "$work/compiler" --nologo -v q
export ORESNET="$work/compiler/oresnet.dll"

mkdir "$work/images"
sed 's/s.count = s.count + 1;/s.count = Integer.div_trunc(s.count, s.count - s.count);/' "$versions/v2.atto" > "$work/crash.atto"
if cmp -s "$versions/v2.atto" "$work/crash.atto"; then echo 'the crashing version is not different' >&2; exit 1; fi
pids=()
build() { bash scripts/build-actor-image.sh "$1" "$work/images/$2" --upgrade-from "$versions/v1.atto" > /dev/null & pids+=($!); }
build "$versions/v2.atto" v2
build "$versions/v3-one-way.atto" one-way
build "$work/crash.atto" crash
for pid in "${pids[@]}"; do wait "$pid"; done

dotnet "$work/clr/Ores.Net.DurableKeyedActors.dll" --deploy "$work/images"
"$work/native/Ores.Net.DurableKeyedActors" --deploy "$work/images"

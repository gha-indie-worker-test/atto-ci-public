#!/usr/bin/env bash
# Compile one .atto actor ahead of time into a native image that a running .NET
# program can load to upgrade its actors (docs/ACTOR_IMAGES_V1.md). Prints the
# image's SHA-256. The same source and tools give the same bytes.
#
# ORESNET may name a built oresnet.dll or oresnet; otherwise it is built here.
set -euo pipefail
usage='usage: bash scripts/build-actor-image.sh ACTOR.atto OUTPUT [--upgrade-from OLDER.atto]'
[[ $# -eq 2 || ( $# -eq 4 && "$3" == --upgrade-from ) ]] || { echo "$usage" >&2; exit 2; }
root="$(cd "$(dirname "$0")/.." && pwd -P)"
source=$1 output=$2
shift 2
[[ ! -e "$output" ]] || { echo "refusing to replace $output" >&2; exit 2; }
. "$root/scripts/native-image-tools.sh"

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
"${oresnet[@]}" emit-actor-image-csharp "$source" --out "$work/Actor.cs" "$@" >&2

cd "$work"
native_object
if [[ $rid == osx-* ]]; then
  cc -O2 -dynamiclib -o image image.o runtime-stubs.c -install_name @rpath/atto-actor-image \
    -Wl,-exported_symbols_list,exports.txt -Wl,-dead_strip -Wl,-x
  imports="$(nm -u image)"
else
  cc -O2 -fPIC -shared -nostdlib -o image image.o runtime-stubs.c -Wl,-soname,atto-actor-image \
    -Wl,--version-script=exports.txt -Wl,--gc-sections -Wl,-z,now -Wl,-z,noexecstack -Wl,-s
  imports="$(nm -D -u image)"
fi
# Anything imported would mean that a runtime or library came in.
[[ -z "$imports" ]] || { printf 'actor image imports symbols:\n%s\n' "$imports" >&2; exit 1; }
cd "$OLDPWD"
cp "$work/image" "$output"
if command -v sha256sum >/dev/null; then sha256sum "$output"; else shasum -a 256 "$output"; fi | cut -d' ' -f1

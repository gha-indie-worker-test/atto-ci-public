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

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) rid=osx-arm64 ;;
  Darwin-x86_64) rid=osx-x64 ;;
  Linux-x86_64) rid=linux-x64 ;;
  Linux-aarch64) rid=linux-arm64 ;;
  *) echo "no actor image support for $(uname -sm)" >&2; exit 2 ;;
esac
version=10.0.15
ilc="${NUGET_PACKAGES:-$HOME/.nuget/packages}/runtime.$rid.microsoft.dotnet.ilcompiler/$version/tools/ilc"
[[ -x "$ilc" ]] || {
  echo "missing the .NET native compiler $version; get it with:" >&2
  echo "  dotnet restore verification/Ores.Net.ActorImageProbe -r $rid" >&2
  exit 2
}
sdk="$(cd "$root" && dotnet --version)"
sdks="$(dotnet --list-sdks | awk -v want="$sdk" '$1 == want { sub(/^[^[]*\[/, ""); sub(/\]$/, ""); print; exit }')"
csc="$sdks/$sdk/Roslyn/bincore/csc.dll"
[[ -f "$csc" ]] || { echo "missing the C# compiler: $csc" >&2; exit 2; }

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
case "${ORESNET:-}" in
  '') oresnet=(dotnet run --project "$root/compiler/Ores.Net.Compiler" -c Release --) ;;
  *.dll) oresnet=(dotnet "$ORESNET") ;;
  *) oresnet=("$ORESNET") ;;
esac
"${oresnet[@]}" emit-actor-image-csharp "$source" --out "$work/Actor.cs" "$@" >&2

# Expected warnings: an actor without arithmetic, and one that compares a field with itself.
# Fixed names, because the compilers and the linker record them in their output.
cp "$root/native/actor-image/System.cs" "$root/native/actor-image/runtime-stubs.c" "$work/"
cd "$work"
dotnet "$csc" -nologo -noconfig -nostdlib -unsafe -nowarn:CS0219,CS1718 -optimize -target:library -deterministic \
  -pathmap:"$PWD=/image" -runtimemetadataversion:v4.0.30319 -out:image.dll System.cs Actor.cs >&2
"$ilc" image.dll --systemmodule image --nativelib -O --noscan -o image.o \
  --exportsfile exports.txt --export-unmanaged-entrypoints --generateunmanagedentrypoints:image >&2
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

#!/bin/sh
# Compile one synchronous .atto program, with classes, to a native executable.
#   scripts/compile-nominal-aot.sh ATTO_LLVM SOURCE OUTPUT
# ATTO_LLVM is the binary built from nominal-compiler/Cargo.toml. CC must be a clang whose
# LLVM is at least as new as the emitted IR needs (22 works; Apple's clang does not).
# The program prints main's value. A checked guest failure exits 1.
# Set ATTO_RUNTIME_OBJECTS to a directory to keep the compiled runtime between runs.
set -eu
[ "$#" -eq 3 ] || { echo "usage: $0 ATTO_LLVM SOURCE OUTPUT" >&2; exit 2; }
include=$(cd "$(dirname "$0")/../src/main/cpp" && pwd -P)
cc=${CC:-clang}
# The compiler does not follow links, and macOS puts temporary files behind one.
work=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$work"' EXIT
source=$2
# A file import needs a package. A program outside one becomes its own.
in_package() {
    directory=$(cd "$(dirname "$1")" && pwd -P)
    while [ ! -e "$directory/.atto.pkg.toml" ] && [ ! -e "$directory/.ores.pkg.toml" ]; do
        [ "$directory" != / ] || return 1
        directory=$(dirname "$directory")
    done
}
if grep -Eq '^import .*from ["'"'"']\./' "$source" && ! in_package "$source"; then
    mkdir "$work/package"
    cp "$(dirname "$source")"/*.atto "$work/package/"
    printf '[package]\nname = "program"\nversion = "0.0.0"\n' > "$work/package/.atto.pkg.toml"
    source=$work/package/$(basename "$source")
fi
"$1" --emit-nominal-llvm-v1 "$source" -o "$work/guest.ll"
cat > "$work/host.c" <<'C'
#include <stdint.h>
#include <stdio.h>
extern int32_t oreslang_nominal_entry_v1(int64_t *);
int main(void) {
    int64_t value = 0;
    if (oreslang_nominal_entry_v1(&value) != 0) {
        fputs("guest failed\n", stderr);
        return 1;
    }
    printf("%lld\n", (long long)value);
    return 0;
}
C
objects=${ATTO_RUNTIME_OBJECTS:-$work}
mkdir -p "$objects"
output=$3
set --
for unit in RecordRegion IntArrayRegion StringRegion StringArrayCodec StringSplit RecordTextRetention ProcessValues; do
    if [ ! -f "$objects/$unit.o" ]; then
        # Renamed into place, so runs that share the directory never read half a file.
        "$cc" -O1 -std=c11 -pthread -I "$include" -c "$include/oreslang/runtime/Native$unit.c" -o "$work/$unit.part"
        mv "$work/$unit.part" "$objects/$unit.o"
    fi
    set -- "$@" "$objects/$unit.o"
done
"$cc" -O1 -Wno-override-module -pthread "$work/host.c" -x ir "$work/guest.ll" -x none "$@" -o "$output"

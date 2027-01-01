#!/usr/bin/env bash
# Build the native library that runs event-sourced actors in a .NET program. LLVM is a
# checkout of atto-source.llvm at the commit in
# verification/fixtures/event-sourced-actor-v1/SOURCE. Put the library next to the program.
#
# TEST_LIBRARY=1 builds it with the faults that the tests use.
set -euo pipefail
[[ $# -eq 2 && -d "$2" ]] || { echo 'usage: bash scripts/build-event-sourced-runtime.sh LLVM DIRECTORY' >&2; exit 2; }
runtime="$1/src/main/cpp/oreslang/runtime" source="$1/src/main/cpp/oreslang/runtime/EventSourcedHostV1.cpp"
[[ -z "${TEST_LIBRARY:-}" ]] || source="$1/tests/event_sourced_host_library.cpp"
case "$(uname -s)" in
  Darwin) name=libatto_event_sourced.dylib flags=(-dynamiclib -install_name "@rpath/$name") ;;
  *) name=libatto_event_sourced.so flags=(-shared -Wl,-z,defs -Wl,-z,now -Wl,-z,noexecstack) ;;
esac
"${CXX:-clang++}" -std=c++17 -O2 -fPIC -fvisibility=hidden -Wall -Wextra -Werror -I"$runtime" "${flags[@]}" \
  "$source" -lsqlite3 -o "$2/$name"

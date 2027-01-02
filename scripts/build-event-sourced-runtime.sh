#!/usr/bin/env bash
# Build the native library that runs event-sourced actors in a .NET program. LLVM is a
# checkout of atto-source.llvm at the commit in
# verification/fixtures/event-sourced-actor-v1/SOURCE. Put the library next to the program.
#
# EVENTLOG can name a checkout of atto-eventlog.rs. Then the library can also keep the actors
# on several computers, and DIRECTORY gets a second library, atto_eventlog_c. Needs cargo and
# protoc.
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
libraries=(-lsqlite3)
if [[ -n "${EVENTLOG:-}" ]]; then
  nodes="$(cd "$EVENTLOG/capi" && pwd -P)" output="$(cd "$2" && pwd -P)"
  cargo build --release --locked --lib --manifest-path "$nodes/Cargo.toml"
  built="${CARGO_TARGET_DIR:-$nodes/target}/release"
  case "$(uname -s)" in
    Darwin)
      cp "$built/libatto_eventlog_c.dylib" "$output/"
      install_name_tool -id @rpath/libatto_eventlog_c.dylib "$output/libatto_eventlog_c.dylib"
      codesign --force --sign - "$output/libatto_eventlog_c.dylib"
      here=@loader_path ;;
    *)
      cp "$built/libatto_eventlog_c.so" "$output/"
      here='$ORIGIN' ;;
  esac
  flags+=(-DATTO_EVENT_SOURCED_NODES='"atto_eventlog_storage.hpp"' "-I$nodes/include")
  libraries+=("-L$output" -latto_eventlog_c "-Wl,-rpath,$here")
fi
"${CXX:-clang++}" -std=c++17 -O2 -fPIC -fvisibility=hidden -Wall -Wextra -Werror -I"$runtime" "${flags[@]}" \
  "$source" "${libraries[@]}" -o "$2/$name"

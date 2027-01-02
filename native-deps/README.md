# Native archive session (opt in)

The archive profile uses the .NET 10 compiler entry point on Linux x64 regular hosts.
It uses the shared LLVM session checker for syntax and handle ownership,
then emits C# with an embedded plan, package, export and lowercase SHA-256.
The guest links the common C launcher through Native AOT direct P/Invoke.
It never loads a user module into the .NET process. Only the separately
authorized host worker loads the module.

Use a patched .NET 10 SDK (tested with 10.0.405) with the Linux x64 Native AOT packs, a C compiler and zlib
development headers. Build session-check from the matching atto-source.llvm
checkout first. Run from this repository with absolute host paths.

```sh
export ATTO_SESSION_CHECKER="$LLVM/session-check"
sh native-deps/check-emitter.sh
sh driver --native-session-v1 regular archive_store session_blocking "$DIGEST" "$SOURCE" > Guest.cs
sh native-deps/link.sh Guest.cs ./guest "$LLVM"
./guest regular archive_store session_blocking "$DIGEST" "$MANAGER" "$MANIFEST" "$HELPER" "$STORE" "$LENGTH" < payload.bin
```

Run the guest in a private working directory. The launcher consumes exactly
LENGTH bytes (canonical decimal, at most 1 MiB) and prints a signed result on
success. Supply trusted tool paths, generated C# and runtime arguments only.
Both the checker and launcher are host build inputs. Never distribute this
driver, launcher or guest to tenant VMs. This archive profile does not extend the general .NET compiler or CLI.

## Locked byte-returning native imports

Use a trusted regular Linux host and the matching atto-source.llvm
checkout. LLVM, SOURCE and all runtime paths must be absolute. HASH is
the operator-approved lowercase SHA-256. The compiler checks one import
and one return of a Bytes call. Never provide this driver to a tenant VM.

```sh
set -eu
export ATTO_BUFFER_CHECKER="$PWD/buffer-check"
c++ -std=c++17 -I"$LLVM/src/main/cpp" "$LLVM/native-deps/buffer-check.cpp" -o "$ATTO_BUFFER_CHECKER"
sh driver --native-dep-v1 regular reverse reverse_blocking "$HASH" "$SOURCE" 'bytes->bytes' > guest.cs
sh native-deps/link.sh guest.cs guest "$LLVM"
./guest regular reverse reverse_blocking "$HASH" "$MANAGER" "$MANIFEST" \
  "$HELPER" "$STORE" "$LOCK" "$LENGTH" < input.bin > frame.bin
```

The trusted host supplies the ABI 1.2 lock, a private working directory,
a deadline and exactly LENGTH bytes through EOF. Require exit zero, then
one little-endian unsigned 32-bit length of at most 1048576 followed by
exactly that many bytes. The shared launcher rechecks the grant and
replaces the guest process with the manager. See
atto-platform-conformance/native-buffer-v1 for both C and C++ fixtures.

# Native archive session (opt in)

This isolated .NET 10 compiler entry point targets Linux x64 regular hosts.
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
driver, launcher or guest to tenant VMs. This covers the archive session v1
subset only. It does not extend the general .NET compiler or CLI.

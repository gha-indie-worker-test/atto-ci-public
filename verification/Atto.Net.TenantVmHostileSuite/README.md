# Hostile tenant suite, from .NET

Runs the shared attack table from `atto-source.llvm` (`tests/tenant-vm/hostile-suite`) against the shared
tenant-VM core, through this repository's host library (`runtime/Atto.Net.Tenancy`), and then checks what that
library promises. The rules of the attacks are in that folder's README. While it runs, other threads force garbage
collections and take managed null faults, because the CLR and the core both handle SIGSEGV.

```sh
cmake -S LLVM/tools/tenant-vm -B core && cmake --build core            # libtenantvm
# LLVM/tests/tenant-vm lowers the guest, to lowered/hostile_bounds
dotnet run -c Release -- core/libtenantvm.so GUEST SHA256 CASES_TSV
```

`AttoSuite.cs` runs the compiled `.atto` actors of `tests/tenant-vm/atto-suite` in the same way, and has to get the answers in
its `cases.tsv`. GUESTS is the folder that holds `atto_counter` and the others:

```sh
dotnet run -c Release -- atto core/libtenantvm.so GUESTS ATTO_CASES_TSV
```

`tools/Atto.Net.TenantRun` is one command that compiles an `.atto` file, starts one of its actors in a tenant VM inside its
own process, sends it the messages and prints the answers. It needs `atto-lower-guest` and `oreslang-llvmc` from
`atto-source.llvm`, and wabt and clang, in `PATH`. `check-run-command.sh` in the same folder as the cases tests it:

```sh
dotnet run -c Release --project tools/Atto.Net.TenantRun -- --core core/libtenantvm.so counter.atto 5 7 -2
```

If the actor takes typed messages, they are JSON, and `init:` comes before the actor's arguments. These guests need
`atto-nominal-wasm` from `atto-source.rs`. `AttoSuite.cs` runs their `typed-cases.tsv` too:

```sh
atto-tenant-run --core core/libtenantvm.so shop.atto 'init:[10]' '{"item":"tea","count":2}' -- --typed-compiler atto-nominal-wasm
```

Passing does not admit untrusted tenants to this backend. That also needs the Spectre tests and an outside
security review.

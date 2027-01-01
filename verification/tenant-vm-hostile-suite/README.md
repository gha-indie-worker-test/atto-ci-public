# Hostile tenant suite, from Rust

Runs the shared attack table from `atto-source.llvm` (`tests/tenant-vm/hostile-suite`) against the shared
tenant-VM core, through this repository's host library (`native/tenancy`), and then checks what that library
promises. The rules of the attacks are in that folder's README.

```sh
cmake -S LLVM/tools/tenant-vm -B core && cmake --build core            # libtenantvm
# LLVM/tests/tenant-vm lowers the guest, to lowered/hostile_bounds
TENANT_VM_LIB_DIR=$PWD/core cargo run --release -- GUEST SHA256 CASES_TSV
```

`src/atto_suite.rs` runs the compiled `.atto` actors of `tests/tenant-vm/atto-suite` in the same way, and has to get the answers in
its `cases.tsv`. GUESTS is the folder that holds `atto_counter` and the others:

```sh
TENANT_VM_LIB_DIR=$PWD/core cargo run --release --bin atto-suite -- GUESTS ATTO_CASES_TSV
```

Passing does not admit untrusted tenants to this backend. That also needs the Spectre tests and an outside
security review.

## One command

`native/tenancy` also builds `atto-tenant-run`. It compiles an `.atto` file, starts one of its actors in a tenant VM inside
its own process, sends it the messages and prints the answers. It needs `atto-lower-guest` and `oreslang-llvmc` from
`atto-source.llvm`, and wabt and clang, in `PATH`:

```sh
cd native/tenancy && TENANT_VM_LIB_DIR=CORE cargo run --release --bin atto-tenant-run -- counter.atto 5 7 -2
```

`check-run-command.sh` in `tests/tenant-vm/atto-suite` of `atto-source.llvm` runs all shared cases through it.

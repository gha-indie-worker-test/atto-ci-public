# Correctness by construction verification

## Shared guest cases

Use Node 24 and Rust 1.90. Set JS and RS to the two checkout roots. Run from the conformance repository root.

```sh
set -eu
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
CARGO_PKG_VERSION=0.2.0 rustc --edition=2021 --crate-name atto_compiler \
  --crate-type rlib "$RS/src/lib.rs" -o "$build/libatto_compiler.rlib"
rustc --edition=2021 verification/cbc-compile.rs \
  --extern atto_compiler="$build/libatto_compiler.rlib" -o "$build/bridge"
node tests/cbc-newtype-parity.mjs "$JS" "$build/bridge"
```

The harness passes identical Atto text into ordinary JS compile and the Rust browser library. It executes successful ESM and Wasm outputs, checks for guest panic, and requires diagnostic identity and zero Wasm bytes on failure. Three shared positives, five shared negatives and six runtime probes plus eleven built-in type denial cases and an ArrayId positive control cover private i64 newtypes. Fixed dimensions and generic Error storage remain outside the test. A native compiler producing Wasm does not demonstrate a Wasm-hosted compiler.

## Protocol and effect reference checks

```sh
node --test tests/cbc-protocol.test.mjs tests/cbc-session-store.test.mjs
z3 verification/cbc-safety.smt2
```

The expected solver sequence is four unsat answers and four sat controls. Signed interval containment justifies the true-edge optimization. The other obligations cover single settlement, stale delivery after migration, monotonic epochs and terminal stability. The controls exhibit invalid guard widening and removal of the epoch fence. Independent delivery variables expose stale replies, successful post-recovery settlement and a duplicate completion if pending-state validation is removed. The formulas model the rules independently of generated code.

The graph oracle expects resolved direct effects and all targets, including handlers. It computes recursive closure. Each function has an explicit ceiling. Calls without a known summary fail. The disposition graph starts at node zero with one owned transaction. A move transfers its obligation outside the graph. Nodes use numeric successor indices. Call edges are ordered normal, throw, raise, cancel, panic with absent effects omitted. Calls leave ownership unchanged. A consuming operation is represented by its own node. A timeout leaves the request pending. A reject restores ownership only after authoritative rejection. The oracle checks every reachable exit and permits cycles without claiming eventual completion. A compiler adapter must establish graph completeness, ownership identity and summaries before using these results.

The session model assumes an independently authorized, durable decision for each actor, incarnation and operation. Epoch changes require an external placement authority. SQLite replaces the model's atomic update with a conditional durable write and retains terminal rows across process exits. Workers synchronize before racing both simultaneous decisions and recovery against an earlier epoch. The race is local to one store. No transport, quorum, identity authentication, atomic external side effect or distributed liveness follows from this test. These checks do not enable actor session syntax or linear types in a guest compiler.

# Scalar callable execution comparison

The shared set has 252 positive programs and 12 negative controls. It reuses
all 228 generated masks in ../callable-virtual-v1/slot_matrix.py and adds
direct calls, local references, combined direct and aliased calls, nullary
invocation, arity, and returned lambdas. Both runner paths take the same
source bytes. Run from this directory with Node 24 and Python 3.

```sh
node run.mjs js "$JS_ROOT/src/program-v2.mjs"
node run.mjs rust "$RUST_ROOT/target/debug/attoc-rust"
node run.mjs rust-opt "$RUST_ROOT/target/debug/attoc-rust"
```

Append `virtual` to each command to run the separate 356-case suite
(316 executions and 40 rejection controls). The runner validates source
hashes and inventory through the sibling corpus checker. The suites
overlap on the 228 mask cases. Report them separately.

Build attoc-rust with cargo build on a supported native Linux x86-64 host.
Use trusted checkouts in a disposable environment. Each native case gets
a fresh directory. Require compilation, process success and exactly eight
signed little-endian result bytes. The JS path executes the generated ES
module and compares a BigInt, including negative values. The scalar and virtual suites check rejection without requiring a specific
diagnostic. The forwarding and bounds suites require exact callback codes. A compiler crash, timeout or guest trap fails the run.

## Coverage boundary

The adapters here run atto-source.js, atto-source.rust (native ELF) and
atto-source.rs (browser Wasm). Other source
repositories discovered in the inventory below are untested by this
runner. Some are specialized targets. Applicability must be established
before qualification. Absence of an adapter is not evidence of rejection.

- atto-lang/atto-source.atto
- atto-lang/atto-source.c
- atto-lang/atto-source.compcert
- atto-lang/atto-source.cranelift
- atto-lang/atto-source.forge
- atto-lang/atto-source.gcc
- atto-lang/atto-source.haskell
- atto-lang/atto-source.hdl
- atto-lang/atto-source.java
- atto-lang/atto-source.lean
- atto-lang/atto-source.llvm
- atto-lang/atto-source.mini
- atto-lang/atto-source.mlir
- atto-lang/atto-source.net
- atto-lang/atto-source.ocaml
- atto-lang/atto-source.qbe
- atto-lang/atto-source.realtime
- atto-lang/atto-source.wasmtime
- atto-lang/atto-source.zig

This comparison does not qualify scheduled waits, actor isolation or resource retirement. Keep the
callable-lifecycle-v1 matrix separate and require both scheduling modes
there. Do not convert unsupported programs into passing negative tests.

## Annotated forwarding

Use the same commands with a final `forwarding` argument to run the 15
pairs in ../callback-forwarding-v1. Each input is checked against its
export digest. Positive cases must execute and return the expected integer.
Negative cases must return the exact callback diagnostic. A generic
rejection fails. Rust must also leave the fresh artifact path absent.
JavaScript compilation must throw before returning a module.

This separate suite exercises closed unary targets and a literal scalar
entry argument. It does not qualify either scheduler mode or actor lifetimes.

## Numeric invocation bounds

Use a final `bounds` argument for 196 combinations of caller and callee
bounds plus 16 boundary and malformed cases. Each inner function in the
matrix makes its minimum required calls. The oracle checks inclusion of the
declared intervals even when the current body meets the outer contract.
The finite upper limit is 4294967295. Use `@never` for exact zero.

## Browser Wasm

Build `atto-source.rs` with `cargo build --bin attoc` and run from here.

```sh
node run.mjs rs "$RS_ROOT/target/debug/attoc" forwarding
node run.mjs rs "$RS_ROOT/target/debug/attoc" bounds
```

The adapter invokes the native compiler on the same Atto bytes, then
instantiates the emitted Wasm without host imports. It checks the i64
result and panic status. Rejections require a diagnostic and no artifact.
Both forwarding and bounds require the expected diagnostic code. These
runs exercise standalone modules in Node. Browser scheduling, worker
isolation and other backends require independent checks.

## Pipeline precedence

Append `pipeline` to the JS, rust, rust-opt or rs command for nine guest
executions and three rejection controls. With subtraction and doubling,
`sub::do 26, 5 |> twice` must return 42. Grouping just the last argument
as `sub::do 26, (5 |> twice)` returns 16. A stage such as `|> sub(4)`
receives the previous result as its first argument.

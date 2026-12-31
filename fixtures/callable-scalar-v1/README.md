# Scalar callable differential cases

This suite extends the coverage in atto-lang/atto-platform-conformance#2394.
Each UTF-8 row in `cases.tsv` contains a unique ID, an i64 result or
`reject`, and a complete single-line Atto program, separated by tabs.
The registry SHA-256 is `7d772745fec8af8e1830cf9ddd66a1d62684a30029e1924dc399cfdf798557ef`.

Run the following from this directory with a fresh destination.

```sh
rustc --edition=2021 check.rs -o /tmp/callable-registry
/tmp/callable-registry /tmp/callable-fixtures
```

Extraction checks structure only. Run the identical TSV through
`tests/callable-registry-v1.test.mjs` in atto-source.js#1352 and
`Callable scalar guest parity` in atto-source.rs#2320. Check digest equality
across all three before comparing results. In the JS checkout use
`node --test tests/callable-registry-v1.test.mjs`. In Rust use
`cargo build --bin attoc` and compile each file with `attoc input.atto -o out.wasm`
in a fresh directory. Invoke the imported JS module or the instantiated
Wasm export main and compare exact signed BigInt values. Rejections require
a compiler diagnostic and no artifact. Treat timeouts, panics, startup errors
and missing cases as failures. Report execution host and compiler SHAs separately.

The 77 successes cover ordinary and explicit calls, subtraction, composition
order, staged curry, declared arity and every proper mask through arity five.
The 25 negatives exercise malformed markers, slot syntax, missing or excessive
arguments and context violations. A whole standalone double colon is admitted
only as a partial slot. Dollar slots remain canonical here. This finite profile
does not certify escaping environments, descriptors, methods, ownership or
JIT-free native hosting.

## Local reference extension

The extractor additionally reads `refs.tsv` (SHA-256
`c8e6d8a445d65283cf2b8aa624d9ca48863bd436334e2e995bb359f30a574ca6`).
Together the files cover 91 successful executions and 38 compile rejections.
Use both files in the listed order. The original registry is unchanged.

A contiguous `name::ref` forms a reference without invoking the target.
This profile admits immutable local bindings of unique fixed-int functions
and earlier plans. The result cannot escape. Each plan has an ordered
sequence of scalar stages. Each stage retains one slot per original
parameter, either an immutable literal or a remaining input. Rebinding
fills only the remaining inputs in left-to-right order. A curry stage takes
one input, even when its result is another callable. Composition requires
two unary stages returning integers. Evaluate the right operand first for
`compose` and the left first for `and_then`. Metadata reads consume no inputs.
The limit is 64 expanded stages. This profile excludes stateful receivers.

## Intrinsic operations

Append `intrinsics.tsv` after the two original registries for 160 unique programs
(98 successful executions and 62 rejections). The new file has SHA-256
`97eab069e189c7f576e970e04195866b47ebc1c89e5987bc513759e7b511bbfc`.
Under atto-lang/atto-spec#1132 an intrinsic cannot be referenced or transformed.
One terminal invocation marker is allowed. A completed transformation yields a
callable whose reference and metadata can be used under the usual rules.
Check that intrinsic references fail even when assigned to a local binding.

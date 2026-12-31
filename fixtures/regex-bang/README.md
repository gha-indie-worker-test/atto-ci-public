# Regex dispatch qualification

Use trusted local checkouts. The harness executes the JavaScript compiler and
compiles local verification sources. No network downloads or credentials are used.

    node tests/regex-bang-js-guest.mjs /path/to/js
    node tests/regex-native-bridge.mjs /path/to/js /path/to/rs /path/to/llvm /path/to/java

The bridge requires Node 22+, rustc, a Linux C++20 compiler with ASan/UBSan
(default g++, override CXX), and a Java 21 runtime with jdk.compiler.
The following revisions were used for the local comparison.

| Source | Revision |
| --- | --- |
| atto-source.js | c8c071a1cb7247af8869de315e48c181d0b64971 |
| atto-source.rs | f6fa52772fb1a811296cebf79539462cd7e15b9e |
| atto-source.llvm | 7eec9875a5c5787e91f6b044c32eb16d23d3e9f3 |
| atto-source.java | 50199659c4c5e5a3073d5f9d92130bb784376db8 |

The JavaScript frontend checks Atto source and recompiles JSON IR. The harness
consumes only the fixture subset (literal strings or decimal i64 interpolation,
constant int arms). It converts the joint dispatch table into one Boolean
acceptance vector per winner, including fallback. Splitting the surrogate gap
preserves the original transition column. Each valid input must select exactly
one arm and return the independently specified integer. Each nonempty input
must also exhaust a budget one scalar below its length on every vector.

The test builds 14 registry examples and two 503-input classifiers (ordinary
and ordered). All 1,020 results per target must agree. The kernel source blobs
are pinned before extracting their implementation prefixes. An upstream change
requires review and requalification. A compiler error, mismatched result or
short run fails the command.

This tests execution of a shared lowering. It cannot establish independent
parsing, native Atto CLI support, binary ABI stability, captures, Graal AOT,
or end-to-end cross-backend parity. The C++ test uses the LLVM repository's
kernel and does not generate LLVM IR. Keep these results separate from
per-backend guest admission in the registry.

For each generated table the harness separately checks coverage, every copied
transition and each unique winner. Both runs start at state zero. Equality of
states after a prefix implies equality after one more scalar because the
clipped interval selects the same transition. By induction the checked tables
select the same final state for every valid input string. The flag check
transfers that state's winner to exactly one accepting vector. This argument
assumes correct scalar decoding and table execution.

Run `z3 formal/regex-bridge-v1.smt2` for five auxiliary arithmetic and
set-membership checks. Each negated property must produce `unsat`. These
lemmas do not verify the implementation of the parser or native code.

## Independent Rust frontend

Build atto-lang/atto-source.rs#2393 with `cargo build --locked --offline --bin attoc`.
Use the guest profile explicitly. The default compiler and general-purpose
template grammar keep their existing admission rules.

    node tests/regex-independent-guests.mjs /path/to/atto-source.js /path/to/attoc
    python formal/regex-decimal-wasm.py

The first command gives each compiler the same source bytes. Node runs the
resulting import-free Wasm and ESM independently. Compare 14 registry cases,
two sets of 503 signed inputs, three arm-isolation cases and four exact-digit
cases. Seven negative programs must produce the expected diagnostics and no
Wasm artifact. A successful comparison covers only the shared closed subset.
The Python check needs z3-solver. It checks modular magnitude and inductive
decimal reconstruction for the Wasm emitter, assuming the stated instruction
semantics. It does not verify the emitted bytes or the complete compiler.

# Closed regex guest profile

This executable subset accompanies atto-spec #852. The quoted constructor is provisional. This document defines the intersection tested here and leaves general language syntax to the language specification.

## Source

```atto
const Regex digits = Regex("\\d+");
const Pattern p = regex! digits;
const Pattern[] ps = [on 5, is int, p];

define pub fnc classify(int n): int {
  const string s = @|${n}|;
  return match<int> s over
    ps[2] -> 42,
    _ -> 0
  end;
}
```

A constant Regex takes one quoted string. Decode Atto string escapes once, then parse the regex. Use two backslashes in source for the regex digit escape. No separate flags argument, inline flags, multiline mode, anchors, lookaround or backreferences are in this profile. A dot consumes one scalar except CR or LF. Groups affect precedence without binding captures. Alternation and lazy quantifiers must still permit a full-string match. An additional ungrouped repetition operator is an error. Parenthesized repetition may itself be repeated. The shared digit class is ASCII. No implicit normalization is performed.

Use a contiguous regex! followed by whitespace and a previously declared Regex name. A Pattern can be stored and selected from a constant mixed array by a constant index. Passing or returning an arbitrary Pattern at runtime is outside this profile. The public Wasm guest exposes one function. Its input is a literal subject or the decimal representation of an i64 parameter. This does not qualify a general string ABI.

## Representation and checks

The high-level match node records the string subject, ordered arms, the explicit first bit, and integer arm bodies. A final wildcard supplies a fallback. Revalidate the serialized program and derive transitions from regex sources. In ordinary mode reject intersections. In first mode the earliest accepting arm wins. Reject uncovered inputs, entirely shadowed arms, invalid operands, out-of-range indices and exhausted proof budgets.

The conformance lowering in tests/regex-dispatch-ir.mjs builds sorted inclusive scalar intervals covering U+0000 through U+D7FF and U+E000 through U+10FFFF. Row zero is initial. Each row has one successor per interval. The terminal flags identify exactly one winner per row. Only after consuming all scalars may a consumer select the corresponding nonnegative i32 result. Expected outputs belong to the test driver. They never determine the transitions.

The Rust guest compiler derives its own tables independently. This conformance representation is internal to the test drivers. It has no untrusted table loader or stable wire ABI.

## Reproduction

Use trusted local checkouts and run from the conformance repository root. Set JS, ATTOC, FORGE, RS, LLVM and JAVA to the relevant checkout paths or the compiled attoc binary. Cranelift uses a populated offline Cargo cache.

```sh
node tests/regex-independent-guests.mjs "$JS" "$ATTOC"
node tests/regex-bang-js-guest.mjs "$JS"
node tests/regex-native-bridge.mjs "$JS" "$RS" "$LLVM" "$JAVA"
node tests/regex-llvm-jit.mjs "$JS"
node tests/regex-managed.mjs "$JS" jvm
node tests/regex-managed.mjs "$JS" net
node tests/regex-forge.mjs "$JS" "$FORGE"
RUSTUP_TOOLCHAIN=1.97.0 node tests/regex-cranelift.mjs "$JS"
python3 formal/regex-decimal-wasm.py
python3 formal/regex-dispatch-lowering.py
z3 formal/regex-bridge-v1.smt2
```

LLVM 19 MCJIT accepts scalar buffers from the driver on Linux x86-64. Cranelift JIT compiles the transition and terminal selections while the driver supplies scalar inputs. JVM and .NET 10 compile generated source. Forge uses runtime scalar assembly for one-hot selection within a four-column group, with a C++ driver choosing the row and group. These checks reuse one frontend. They cannot certify independent frontend parity, general guest AOT, or the full target registry. The SMT checks cover individual arithmetic obligations.

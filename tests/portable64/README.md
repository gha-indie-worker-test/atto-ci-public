# Portable 64-bit reference checks

Use the dependencies in .github/workflows/portable64.yml on Linux AMD64.
Run python tests/portable64/verify.py with an optional path to the sibling
atto-target-profiles profiles/portable64-v1.json. CI runs standalone.
Set ATTO_FORGE_INCLUDE to an existing Forge include/atto directory to also
exercise checked_i64.hpp against all signed rows with GCC C++20 and UBSan.
The initial comparison used blob 856e554994591f73ee4d74d10385c1e39d9d42f8.
Forge returns optional values, so this adapter distinguishes success from
failure without classifying the failure.

The Python oracle uses unbounded integers. The C harness requires the expected
status and checks both destination words on every row including errors.
The four arithmetic proofs cover add and subtract models. Three additional
proofs check the span predicate for capacities bounded by 16, 32 and 64 bits.
These are mathematical models. Product and division coverage is differential.

GCC executes natively. Unicorn runs Thumb, AArch64, IA-32, RV32 and RV64.
Node executes wasm32. AVR and MSP430 compile only the arithmetic kernel as
relocatable objects. No test certifies Atto guest compilation, a particular
board, interrupt behavior, transport or timing.

Set ATTO_JS_ROOT to the root of a trusted atto-source.js checkout to compile
five dynamic Atto functions and execute the signed oracle rows in both normal
and JIT-disabled Node. The adapter checks exact BigInt values and the JS
backend's two distinct RangeError prefixes. This measures the scalar compiler
subset and its JS error mapping. Typed catch/trap behavior remains untested.

The same seven executing targets also run 1,680 unsigned byte-span cases.
The Python oracle uses exact index × stride + width. The compiled C fixture
uses checked two-word multiplication, compares the remaining capacity before
narrowing and preserves the destination on failure. A return value of
1,000,000 plus the zero-based row index identifies a span failure. These
are ABI offset checks only. No pointer is constructed or dereferenced.

The shift suite checks all valid counts for signed 64-bit `<<<`, `>>>` and
`ashr` against Python integers. Negative, oversized and high-word-only
counts must fail without writing either result word. A failure code of
2,000,000 plus the row index identifies the shift fixture. This does not
change the ten arithmetic modes used by the JS and Forge adapters.

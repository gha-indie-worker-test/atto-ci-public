# Decimal rounding mode pattern qualification (v1)

Status: abstract proof passed locally; compiler and native execution not established.
This supplements the existing decimal-precision-v1 reference contract; it does not replace it or claim support for the reserved decimal primitive.

## Contract
For a canonical nonnegative quotient magnitude q, positive denominator d, and remainder 0 <= r < d, select either q or q+1, then apply the result sign. Exact division retains q for every valid mode. Inexact UNNECESSARY throws a typed Error. An invalid external spelling must be rejected by context construction even if a subsequent quotient would be exact. The internal Invalid arm raises a typed Error when reached on the inexact path. No case folding, whitespace trimming, Unicode normalization, or silent fallback. The enum dispatch has no wildcard so adding a variant requires updating arithmetic dispatch.

| Mode | Inexact increment condition |
| --- | --- |
| UP | always |
| DOWN | never |
| CEILING | positive result |
| FLOOR | negative result |
| HALF_UP | 2*r >= d |
| HALF_DOWN | 2*r > d |
| HALF_EVEN | 2*r > d or (2*r == d and q is odd) |
| UNNECESSARY | throw instead of a value |

Use mathematical integer comparisons or equivalent exact arithmetic; avoid overflowing fixed-width 2*r. Canonical zero is not negative. No binary floating approximation.

## Qualification
All compiler entries (Java, LLVM, Rust, Wasm, JS, Forge, .NET and Cranelift) begin NOT_EXECUTED for this new contract, independent of prior narrower numeric capabilities. Test all eight modes against exact and inexact values, below/at/above halfway, positive/negative signs, both tie parities including zero and limb boundaries; exercise carry, precision and scale bounds, invalid strings including embedded NUL, whitespace and non-ASCII, and typed exceptions. Reject duplicate or missing enum arms and incompatible result types before artifact emission. A host test is not guest evidence. Record compiler commit/tree, toolchain, fixture digest, emitted artifact and observed result/diagnostic. Unsupported profiles must fail closed.

## Proof boundary
formal/DecimalRoundingPatternV1.smt2 proves dispatch equivalence to a separate adjacent-distance oracle for unbounded integer magnitudes under the preconditions above, exactness, exceptional outcomes, even tie parity, and directed rounding. Expected seven UNSAT results followed by three SAT negative controls. Locally checked with Z3 4.13.3.0; Git blob 4f8788afbdb9364c814faf3233178e054ebc58a0. This does not prove BigInt operations, string decoder identity, resource bounds, scale adjustment, sign application, parser, lowering or actual backend code. The independent .NET source-model tests are bounded evidence only.

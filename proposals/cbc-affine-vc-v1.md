# CBC affine integer verification conditions v1 (draft)
Scope: closed mathematical-integer affine inequalities, independent checking; no source grammar, runtime effect or backend admission. Coordinates CBC06/07/09/10/14/19 in #631 and conformance #1826. This supplements, not replaces, the checked-withdrawal and design-by-contract proposals.

## Wire value
A decoded JSON VC has exactly version (1), theory ("affine-int-ge0"), id, variables, assumptions, goal. Variables are ordered distinct identifiers (1..16); at most 64 assumption rows. ID/variable spelling is ASCII letter then ASCII letters/digits/underscore/dot/colon/hyphen, at most 96 characters. Every row contains exactly n+1 canonical decimal integer strings: constant first, then coefficient for each variable, denoting c + sum(ai*xi) >= 0. No plus sign, leading zero, negative zero, whitespace or exponent; maximum 80 characters each. Reject malformed/unsupported values; a transport must additionally bound bytes and JSON nesting and reject duplicate keys before decoding. The current reference API consumes already-decoded values, not arbitrary host objects.

## Evidence and checking
- null evidence: UNKNOWN.
- {kind:"counterexample",point:[...]}: validate every assumption at the integer point and the strict negation of the goal; report DISPROVED only when both hold.
- {kind:"combination",witness:[...],weights:[...]}: check the witness satisfies every assumption (nonvacuity); each weight is a nonnegative integer, one per assumption. Form the exact weighted sum. Its variable coefficients must equal the goal's and its constant must be <= the goal's. The resulting implication is PROVEN in this theory. Arithmetic must be exact; bounded implementations must return UNKNOWN rather than wrap or truncate. Invalid evidence is INVALID, never proof of the opposite claim.
- This certificate language is deliberately incomplete. A true implication may have no expressible certificate. It does not prove postcondition adequacy or exact implementation equivalence by itself; a trivially true goal can be valid but weak. Satisfiable witness checks only assumption nonvacuity.

## Compiler obligations and identity
Only the trusted production type/ownership/effect checker may establish source facts and generate the expected VC. Candidate proof producers are untrusted. Before strict admission, independently bind the expected VC, symbol/CFG origin, scope, assumptions, source and compiler tree, target/profile, proof/checker version and artifact digest; verify complete obligation coverage and invalidate on semantic change. IDs are diagnostic labels, not authentication. No compiler may admit an artifact based on a self-declared VC, a model-only result, an absent obligation or a cached UNKNOWN. Machine arithmetic, cleanup, effects, calls and actual lowering are separate obligations. Exact-hash receipt transport and production extraction remain future work.

## Reference implementation
Conformance draft formal/cbc-affine-vc-v1.mjs checks this fragment with BigInt, paired generated controls and counterexample tests. Native adapters should produce the same rows and use the same result vocabulary. Reference tests and native host producers are not compiler-generated guest execution.

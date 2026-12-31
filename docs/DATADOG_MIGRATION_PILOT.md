# Draft: migration evidence admission

Keep existing conformance fixture ownership. Add a migration evidence manifest referencing existing feature IDs and backend receipts, not duplicate fixtures. Each required positive case needs source hash, compiler tree, target profile, actual guest artifact and executed outcome; negative case requires exact compiler invocation, diagnostic code/span and no output artifact when rejection is required.

## Invariants
No aggregate PASS if any mandatory case is absent, skipped, unsupported or not executed. A host-model proof is separate from guest execution. Performance observations are admissible only after correctness gates pass and must refer to the same program and profile. Cross-backend disagreement cannot be resolved by majority voting alone.

## Test matrix
Missing case, duplicate case, wrong source/tree/profile, fabricated host-only pass, zero-step job, stale receipt, invalid diagnostic and mixed supported/unsupported cases must fail closed. Reuse existing receipt schemas and validators where possible; first inspect current conformance registry. Coordinate migration replay with atto-compilers-parity-testing and target compatibility with atto-target-profiles. Draft only, no evidence claimed.

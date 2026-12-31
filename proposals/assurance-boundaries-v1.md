# Assurance boundaries v1 (proposal)

A score can order eligible records. Only a trusted catalog lookup can establish
the release year. The guarantee is relative to an immutable source snapshot
and an independently supplied request. Neither intent extraction nor historical
accuracy follows from the lookup.

## 1–5. Evidence

Treat Predicted<T> as untrusted data. A successful guard produces
Validated<T,P> for one immutable value and predicate. A source verifier
holding the issuer capability may mint Verified<T,S> only after matching
the record identity, actual field, revision and policy. Carry the value SSA
identity, normalized predicate, source, revision and policy as witness
indices. At joins retain facts common to every incoming path. Reassignment,
mutable alias writes, revision changes and revoked authority invalidate
dependent facts. A fresh read requires fresh validation. FFI, casts, generic
instantiation and deserialization cannot manufacture a witness. An imported
receipt is untrusted until rechecked. Proven<P> binds a proposition and its
assumptions to an independently checked proof. It cannot replace a source
observation. Reject an unsupported proof format.

## 6–10. Obligations and state

Refine release years to [1888,9999] for this example and ratings to finite
[0,5]. Reject NaN and infinities. Require a known immutable snapshot and
well-formed request before ranking. Ensure every nonempty result has matching
ID, year and revision. Preserve this invariant across retries, cancellation,
suspension and audit writes. Consume Pending exactly once into Presented or
Abstained. No reuse after close. A retry starts a new operation. Never treat
an error, timeout or absent row as evidence.

## 11–15. Effects and lowering

Keep inference, nondeterministic, network, unsafe, blocking and suspends
independent. Propagate direct effects to a fixed point over the resolved call
graph, including cycles. Unknown calls require an explicit trusted summary
or rejection. An empty declared set admits only pure callees. Deterministic
inference still returns a prediction. Preserve ownership checks in every mode.

| Profile | Mandatory behavior |
|---|---|
| Standard | Reject refuted contracts. Guard unknowns only where a complete runtime check exists. |
| Strict | Also require boundary provenance and restrict unsafe calls to approved adapters. |
| Verified | Reject every unresolved mandatory proof before code generation. |
| Critical | Additionally require checked proof artifacts and static bounds on resources. |

After ownership MIR, attach facts to SSA values and emit obligations for
calls, returns, loops and transfers. Lower a guard before the operation it
protects, including every exit path. A failed guard cannot reach the sink.
For strict proof profiles, unknown, timeout and missing obligations prohibit
emission. Verify lowered IR preserves dominance and failure paths. No
profile permits turning runtime data into a compile-time observation.

## 16–20. Numerical layer

Vector element type, length, model revision and preprocessing identity must
match. Tensor contraction requires equal inner dimensions and checked
allocation sizes. Compare SIMD results to a scalar reference with a declared
tolerance. Reject zero norms and nonfinite inputs. Approximate retrieval can
omit eligible items. It must never introduce an ineligible output. Inference
scores are untrusted even when the model is locally compiled.

## 21–25. Actors and replay

Allow retrieval actors to send proposals only. The independent verifier
owns the snapshot capability. Presentation accepts only a matching witness
and rechecks freshness when required. Keep actor queues bounded, terminate
on exhausted retries and publish nothing on cancellation. Record the
operation, normalized request, catalog and model revisions, ordered inputs,
scores, selected ID or abstention reason and policy version. Replay recorded
outputs without rerunning inference and compare the decision. Protect the
audit log separately against modification.

## Executable subset

The two-candidate fixture uses immutable catalog revision 3. IDs 7 and 9
match 2014, ID 8 matches 2015. Other IDs or revisions fail closed.
Return zero if neither qualifies, otherwise return the qualifying ID with
greater signed score, preferring the earlier candidate on ties. The ID
returned by this fixture is an observable test result, never a production
witness. See atto-platform-conformance #2313 and atto-formal-verification #123.

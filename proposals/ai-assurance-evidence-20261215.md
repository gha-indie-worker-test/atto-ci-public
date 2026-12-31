# Proposed assurance semantics

Status: draft; not normative until reviewed.

Predicted<T> carries no truth guarantee. Validated<T,P> witnesses predicate P over an immutable value snapshot. Verified<T,S> witnesses a source claim at a specified revision and policy. Proven<P> requires a checked proof under an explicit trusted base.

Evidence constructors are sealed. Ordinary casts, generic instantiation, FFI and deserialization cannot mint trusted evidence. Mutation invalidates value-bound evidence; freshness and revocation must be checked at use when policy requires. Effects are independent of assurance: deterministic inference can be wrong.

Profiles: Standard permits specified runtime checks; Strict requires provenance at trust boundaries; Verified rejects unknown mandatory proof obligations; Critical additionally requires resource bounds and proof checking. No profile may disable memory safety.

Open questions: canonical value identity, proof erasure, source revision representation, syntax and ABI. All backends must share rejection semantics.

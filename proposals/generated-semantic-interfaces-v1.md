# Generated semantic interfaces v1 — candidate
Status: proposal; no backend or AOT certification. Extends [incremental compilation unit boundaries](incremental-compilation-unit-boundaries-v1.md); does not alter namespace modes, source grammar, visibility or import semantics.

## Producer and consumption
Source is authoritative. A compiler emits a generated human-readable .attoh report and canonical .attoi semantic metadata from its resolved declarations, not a textual scan. The report is not an independently editable source file. A complete interface covers exported declarations and transitive type identities, ordered parameters and defaults, generic constraints, constant values, ownership/lifetimes, effects including throw/raise/panic/suspension, actor protocols, and required capabilities. Missing coverage is explicitly unsupported, never inferred absent. Package-only declarations require the verified package identity. Private implementation is omitted unless required for specialization, compile-time evaluation or inline consumers; those bodies are separate dependency witnesses.

Semantic identity follows the existing package and namespace modes proposal. Discover declaration skeletons for dependency SCCs, then resolve all exported references and validate the SCC before making it available. An interface may be consumed provisionally before codegen finishes only inside the same trusted build snapshot; failed producer validation cancels dependent work. Final publication requires all applicable semantic, proof, ABI and artifact gates. Do not use provisional interfaces as persistent cache hits.

## Fingerprints and linking
Use versioned, domain-separated SHA-256 of unambiguous canonical fields; stable identity excludes source order where order has no semantic meaning. Separate API, ABI (target/data layout/calling convention), implementation, embedding, effects, ownership and proof dependencies. Parameter/field order is preserved. Reject duplicates and unresolved identity. The existing authenticated cache admission rules continue to apply: a matching digest alone is not provenance. No .attoh text is accepted as trusted metadata.
Static linking, dynamic linking of already compiled native code, and hybrid linking are independent of compilation granularity. Static and dynamic AOT can both be JIT-free. A loader must check target ABI and authenticated semantic/contract compatibility; it must not treat an unchanged ABI as a proof of equivalent behavior. No runtime loading feature or guest authority is introduced by this proposal.
Use a bounded worker pool with CPU and memory budgets; schedule ready SCCs and codegen tasks, cancel descendants on failure and publish complete artifacts transactionally. No cross-backend reuse without validated compatibility of the relevant stage.

## Initial report-only scalar projection
Reference pilot consumes checked declaration facts, not arbitrary Atto source text or importable headers. Each row identifies a public, closed scalar function with a simple ASCII identifier, ordered int/bool parameters, and int/bool/void result. This projection cannot claim exhaustive interface coverage or export authority. Reject unsupported types, duplicates, malformed identifiers and excessive sizes. Canonical output orders functions by name then arity and preserves parameter order. Parameter names are intentionally outside this narrow positional projection; full named/default calls must carry them in the complete format. The pilot is diagnostic-only, not .attoi, ABI metadata, an effect proof, a cache key, or a linker input.

## Conformance gates
- Input order permutations produce identical report bytes; parameter order and result changes alter the report.
- Private body edits need not invalidate importers; embedding, constants, effects and ownership changes invalidate their relevant consumers.
- Missing, duplicate, unresolved, stale or unsupported declarations fail closed.
- Independent and cyclic namespaces match clean-build results; source deletion, negative lookups, target/profile changes and failed producers invalidate dependent work.
- Parallel worker counts 1/2/4/8/16 produce equivalent checked outputs and guest behavior; compare clean and incremental compilation and record actual work counts.
- Verify ABI and effect incompatibility, incomplete proof, corrupted artifacts and interrupted publishing; no untrusted reuse.
- Record backend-specific exact head, executed tests, and guest receipts separately. All compiler profiles remain NOT_EXECUTED for this proposal until demonstrated.

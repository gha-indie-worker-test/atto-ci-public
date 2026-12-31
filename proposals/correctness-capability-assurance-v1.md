# Correctness and capability assurance

Status: DRAFT reconciliation register; NOT_EXECUTED. Existing normative contracts remain authoritative. Tracks #960.

Consolidate five pillars: representation, construction, transition, capability and verification. Require exhaustive ADTs, explicit optional values, definite initialization before publication, typed lifecycle transitions, nominal units and checked narrowing. Untrusted inputs require validation; authority is explicit and revocable with defined in-flight semantics. Reconcile #946/#947/#948/#942; no competing syntax. Tests: impossible order states, incomplete actor publication, stale capability, wrong unit, overflow, invalid deserialization and nonexhaustive matching. Formal obligations must distinguish proof from runtime checks.

## Qualification gate
Map each obligation to canonical clauses and exact competing diffs, preserve unique legacy work, and resolve discrepancies before ratification. Add positive and negative executable guest fixtures, formal models where applicable, and exact-head evidence for every Tier-1 backend. No backend certification or implementation claim. Full AOT, zero guest GC, actor isolation and stackless continuations are invariant. AI attribution: OpenAI GPT-6.2 Sol.

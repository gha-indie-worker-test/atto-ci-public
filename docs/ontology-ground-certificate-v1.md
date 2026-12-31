# Ground closure certificate v1 — bounded verification model

This is a model over an already-grounded finite positive program with at most eight fact IDs, at most 256 rules, and a productive trace of at most eight steps. It does not decode untrusted input or authenticate claims.

For initial set I, rules P, claimed result C and ordered rule indices, replay from I. Every step must have all premises in the current set and add exactly one new fact in C. After replay require exact equality with C, then independently check every rule for saturation. All identifiers are confined to the declared finite universe. Resource exhaustion is indeterminate, never a successful proof. No partial fact set is returned.

**Soundness argument:** inductively, the replay set is a subset of every P-closed superset of I. Therefore C is a subset of their intersection. The saturation check and initial inclusion establish that C is itself a closed superset, hence contains the intersection. Together these imply equality. Positive finite ground programs admit a productive trace: repeatedly apply any enabled rule whose head is absent; each step strictly increases the finite set, so at most universe-size minus initial-size productive steps occur. This argument assumes a complete grounded rule list; it does not prove typed grounding, import completeness or provenance.

The executable model exhausts 256 two-atom rule programs with four initial sets, 94,208 candidate claim/trace combinations, 1,280 accepted certificates, 8,896 work-budget cutoff checks, and five invalid controls. It compares acceptance with an independently enumerated intersection of closed supersets. This is bounded implementation testing and a mathematical argument, not an unbounded mechanized theorem or production certificate format.

A future wire certificate must bind exact canonical program and asserted-fact digests, semantic version, bounded grounding, and snapshot identity. A successful closure certificate only establishes semantic derivability and saturation relative to that program; it cannot grant capabilities or authorize an effect.

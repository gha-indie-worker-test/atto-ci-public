# Named implementation selection v1

**Status: PROPOSAL, 2026-12-29.** Nothing here is implemented or qualified yet.

Separate import, activation and selection. Importing an exported named impl binds its canonical identity only; it never registers a global instance or executes code. Canonical implementations remain globally coherent under the existing language rules. Named alternatives are opt-in evidence, not additional canonical instances. Exact syntax below is illustrative pending audit of existing impl and use grammar.

```atto
import impl JsonSerializer from pkg '@org.foo.json';
import impl XmlSerializer from pkg '@org.foo.xml';
use impl JsonSerializer;
```

## Identity and resolution

Identity binds locked package identity, declaration identity, trait and target type identities, generic parameters and constraints. Alias changes only local binding. Anonymous implementations are not importable by invented names. Export visibility and authority apply transitively. Importing a package or wildcard never activates alternatives. Activation is lexical, non-transitive, and independent of import order. Resolve an obligation using explicit evidence first, otherwise applicable lexically activated alternatives, otherwise canonical evidence. Reject multiple applicable alternatives; no order-based tie break or silent fallback after a selected implementation fails. Nested scopes inherit activation; conflicting inherited alternatives require explicit selection, not implicit shadowing. Candidate applicability and generic overlap must be deterministic and bounded; reject unresolved ambiguity. Explicit call selection is proposed as `customer.serialize() using impl JsonSerializer`; scoped activation as `use impl JsonSerializer;`. Neither syntax is normative until grammar audit.

## Safety and coherence

Canonical coherence and existing orphan/authority restrictions remain unchanged. Named alternatives require explicit trait/type extension permission as defined by the language; do not grant authority merely by importing. Compiler-recognized ownership, transfer, layout, equality/hash invariants and other safety-critical contracts cannot be replaced by arbitrary alternatives. Any collection or abstraction whose invariants depend on evidence must retain the same evidence identity throughout its lifetime; incompatible evidence cannot be substituted. Verify trait conformance, receiver and generic constraints, effects including suspension/blocking, ownership, invocation cardinality, capabilities and actor isolation. No hidden global state changes or runtime registration. Generic calls must carry resolved evidence explicitly through typed HIR and ownership MIR; definition-site resolution cannot be changed by consumer imports. Evidence-dependent specialization and ABI metadata must identify the chosen implementation. Dynamic dispatch, if separately supported, must preserve the same contracts; no interpreter.

## Precompiled dependencies and incremental compilation

Export implementation identity, trait/type identities, constraints, effect and ownership signatures, target ABI, artifact digest, specialization requirements and proof receipt references. Validate against authenticated lock and artifact metadata. Missing generic body or compatible specialization fails closed. Record evidence and candidate-set dependencies for invalidation; a changed candidate set can change ambiguity even when selected body is unchanged. Reuse unaffected package, namespace and actor compilation units only when all semantic and artifact dependencies remain valid.

## Qualification gates

Audit existing syntax and coherence first. Test import without activation, wildcard nonactivation, private and anonymous rejection, aliases, lexical inheritance and scope exit, conflicting alternatives and order independence, explicit selection, canonical fallback, generic overlap, evidence propagation, safety-critical rejection, effect/ownership mismatch, collection evidence consistency, precompiled ABI mismatch, stale locks and incremental invalidation. Require executable AOT fixtures and cross-backend parity before claiming support. No runtime registration or interpreter.

## Explicit lexical blocks

Use explicit block syntax rather than anonymous braces. Inside an enclosing executable scope with customer in scope:

```atto
block {
    use impl JsonSerializer;
    let json = customer.serialize();
}
block {
    use impl XmlSerializer;
    let xml = customer.serialize();
}
```

A block establishes lexical scope, not initialization, task, thread, actor or heap creation. Selection is compile-time only. Locals and activated evidence do not escape; values may escape only under normal ownership and evidence-dependent type rules. Nested blocks inherit enclosing evidence; ambiguity requires explicit disambiguation. An init block establishes initialization lifecycle and may also contain lexical activation. Importing an impl never triggers initialization. Function and module scopes may select evidence independently. This proposal does not change package-level execution admission or initialization ordering. Test sibling isolation, nested inheritance, scope exit, initialization ordering preservation and no runtime registration.

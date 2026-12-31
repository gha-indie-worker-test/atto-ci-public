# Finite ontology concepts v1

**Status: proposed source profile.** This profile lowers declared concepts,
relations, and asserted facts to the finite ontology IR.

```atto
define ontology DistributedSystems as
  entity Actor;
  entity Protocol;
  relation coordinates(Actor, Protocol);
  constant coordinator: Actor;
  constant lease_protocol: Protocol;
  fact coordinates(coordinator, lease_protocol);
end
```

An `entity` declares a nominal concept local to the ontology. `constant`
declares one finite individual of exactly one entity. `relation` declares an
ordered list of entity types, including an empty list. `fact` asserts a
relation application with exactly the declared argument types. References
may precede declarations. Compare identifier spelling exactly and keep
ontology scopes independent, even when two ontologies define the same entity
name.

Within this profile an ontology name, entity name, relation name, or
constant name uses the ASCII source identifier form
`[A-Za-z_][A-Za-z0-9_]{0,63}`. Separate namespaces exist for entities,
relations and constants. Duplicate declarations within one namespace and
duplicate ground facts are errors. An unresolved reference or mismatched
argument fails before emission. Each member ends in a semicolon.

An explicit compiler export selects one ontology in a dedicated source unit.
This profile permits ASCII whitespace and line comments, with at most 65,536
source bytes and 512 members per unit. Relation arity is at most eight.
Validate every declaration in the unit before exporting. Sort finite-IR
records by tag and then ASCII bytes. The example exports:

```text
ATTO-ONTOLOGY-FINITE/1
C|coordinator|Actor
C|lease_protocol|Protocol
R|coordinates|Actor|Protocol
F|coordinates|coordinator|lease_protocol
```

The output carries the selected ontology's local IDs. Preserve the ontology
name in artifact metadata when retaining multiple ontologies. An unused
entity has no finite-IR record, so source metadata must retain its
declaration if consumers need to enumerate concepts.

Subtyping, cross-ontology mapping, invariants and source-level rules require
their own syntax and lowering. A declaration in this profile creates no
guest type, runtime capability, effect authority or proof certificate.
The existing typed byte evaluator continues to accept supported finite IR
rules. See [finite IR](ontology-finite-ir-v1.md) and
[ontology guardrails](ontology-guardrails-v1.md).

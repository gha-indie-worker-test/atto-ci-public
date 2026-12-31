# Schema-bound checked SQL relational typing v1

Status: proposed semantic contract; no production backend admission implied.
Companion: checked-template-literals-v1.md, atto-platform-conformance #1872,
atto-source.java #2137, #3575, #3588.

## Syntax and authority

Both `sql<schema=xyz>"SELECT ..."` and `sql<schema=xyz>|"SELECT ..."|`
use the contextual checked provider grammar. Resolve xyz to the canonical
compile-time define schema declaration, never to a runtime string. Dialect
and version come from the schema or an explicit compatible provider option.
Reject unknown schema/dialect, unsupported syntax and ambiguous columns;
never fall back to an unchecked string. Existing unconfigured portable SQL
is not evidence of this profile. Explicit string conversion erases the typed
query metadata, not the compile-time validation requirement.

The schema IR carries stable table/column identities, SQL type, intrinsic
nullability, key constraints and dialect. Aliases create fresh relation
instances, including self-joins; a column's origin is not merely its name.
Parameter metadata records ordered occurrences, unified dialect types and
nullability constraints. Runtime parameters remain separate from SQL text.
Interpolated identifiers/expressions are outside this v1 profile.

## Relational rules

For a relation R, N(R,c) is a conservative Boolean: true permits NULL, false
guarantees non-NULL. A missing relation instance is represented by a distinct
presence fact, not by changing the intrinsic schema. A join combines the
visible scopes and validates ON in the input scope. For ordinary ON joins:

| Join | Left output N | Right output N |
|---|---|---|
| INNER | N(L,c) | N(R,c) |
| LEFT | N(L,c) | true |
| RIGHT | true | N(R,c) |
| FULL | true | true |
| CROSS | N(L,c) | N(R,c) |

Propagate inherited nullability across nested joins; do not reset from the
base schema. WHERE retains only TRUE under SQL three-valued logic. A direct
WHERE c IS NOT NULL establishes non-nullness of c in surviving output rows.
If c is an intrinsically non-null witness for a particular relation
instance, then that instance is present; restore only its intrinsic
non-null guarantees, and only when the join history establishes that the
witness and restored columns are null-extended together. A nullable
payload remains nullable. Do not infer presence from a COALESCE expression
or from a disjunct unless all TRUE branches imply presence. ON filtering
does not imply WHERE filtering: unmatched preserved-side rows can survive.

USING/NATURAL merged output columns, arbitrary expression refinement,
correlated subqueries, aggregates and dialect-specific coercions require
separate typing rules. Until implemented, explicitly reject rather than
claiming full SQL support. Cardinality defaults to zero-or-more; tighten
only from proven constraints and relational operators.

## Core soundness argument (paper proof, not machine checked)

Assume input rows satisfy their relation nullability judgments, SQL ON
matches only TRUE, and outer joins null-extend all missing-side fields.
Induct on the relational tree. Base table rows satisfy declared nullability
when the database conforms to the schema. A matched join row concatenates
two input rows, so any field with false output N is non-null by induction.
For an unmatched row, every synthesized field lies on the null-extended
side and has true output N; other fields obey the input judgment. A filter
returns a subset, preserving the judgment. For a direct IS NOT NULL filter,
every surviving row has a non-null tested value. A non-null witness excludes
the null-extended alternative for its associated presence group. Intrinsic
nullable fields are not strengthened. Projection of a direct column
preserves the corresponding judgment. Thus the stated subset never exposes
a nullable value as non-optional, assuming correct dialect semantics,
schema compatibility and implementation refinement. This argument does not
prove parser correctness, general expressions, runtime decoding or arbitrary
schema migration compatibility.

## Evidence and promotion

The independent real SQLite oracle in conformance #1872 checks 1,024 bounded
join cases, 1,536 result rows, 384 null-extension witnesses and 448 surviving
nullable payloads, in normal and optimized Python. This is bounded reference
evidence, not a proof of any compiler. Require actual parser-to-typed-IR
execution of shared positive and negative fixtures on Java, LLVM, Rust,
Wasm, JS, .NET, Forge and Cranelift (HDL may explicitly report unsupported).
Report NOT_EXECUTED separately from unsupported and passing. Require nested
outer joins, self aliases, ON/WHERE distinction, OR counterexamples,
duplicate aliases, ambiguity, absent schemas, mismatched parameters and
schema fingerprint drift before declaring the corresponding profile done.

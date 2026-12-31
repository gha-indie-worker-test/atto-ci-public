# Branding migration disposition v1 (draft)

AttoLang (formerly Oreslang / ores-lang) is the canonical language identity.
The organization is `atto-lang`; the developer CLI is `atto`, the compiler
CLI is `attoc` where implemented, the formatter project is `atto-format`,
and new source uses `.atto`. This is a naming contract, not certification
that every backend exposes these commands.

## Scope

This finite model concerns executable identifiers, historical provenance,
ABI/wire identifiers and pinned fixtures. Ordinary unambiguous documentation
prose may be corrected directly without changing command examples. A legacy
identifier must not be removed merely because its spelling is deprecated.

Let H = historical provenance, B = ABI/wire compatibility identifier,
P = pinned fixture, A = active executable identifier, C = verified canonical
replacement, L = verified legacy compatibility alias. All are Boolean
predicates; absent evidence is false. Classification is supplied by reviewed
inventory, not guessed from a substring.

Define F = H OR B OR P.

| Condition (in priority order) | Disposition |
| --- | --- |
| F | LABEL_PRESERVE |
| not F and A and C and L | MIGRATE_WITH_ALIAS |
| otherwise | HOLD |

LABEL_PRESERVE preserves the exact identifier; explanatory prose must indicate
historical or compatibility status. HOLD prohibits executable rename until
the missing classification or evidence is supplied. MIGRATE_WITH_ALIAS
requires exact-head positive and negative tests for both entry points and
retains legacy behavior. No rule authorizes changes to frozen fixture bytes.
Retiring aliases is outside this model.

## Proof obligations

1. Frozen identifiers are always preserved: F implies LABEL_PRESERVE.
2. A migration implies not F AND A AND C AND L.
3. Inactive identifiers cannot be migrated.
4. Unverified canonical replacements cannot be advertised through migration.
5. Unverified aliases cannot be advertised through migration.
6. Unclassified non-frozen identifiers fail closed.

The ordered definition immediately establishes obligations 1–6 by case
analysis on F and the conjunction A AND C AND L. This is an abstract proof,
not a proof of a parser, compiler, actual CLI alias, ABI or runtime.

A standalone Rust reference model suitable for execution with
`rustc --test branding-migration-model.rs -o branding-migration-model && ./branding-migration-model`
is in the adjacent source file. It is independent of target backend.

## Backend refinement obligations

For each Java, Rust, LLVM, Forge, JavaScript, .NET, Cranelift and Wasm backend,
record actual executable names and exact source head. Verify supported
`--help`, `--version`, valid and invalid .atto inputs, exit status and output
equivalence for aliases where present. Unsupported or unexecuted tests
must be recorded explicitly. The finite model does not establish these
refinement obligations.

## Evidence

A separate interactive bounded enumeration on 2026-12-04 evaluated all 64
Boolean valuations, 384 assertions, and detected three defective decision
functions (unconditional migration, loss of historical preservation, and
migration without alias evidence). Dispositions: 56 LABEL_PRESERVE,
7 HOLD, 1 MIGRATE_WITH_ALIAS. The Rust reference file is supplied for
independent reproduction; its compilation/execution and GitHub Actions
are NOT_EXECUTED at the time of this draft.

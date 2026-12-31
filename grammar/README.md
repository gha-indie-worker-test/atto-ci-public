# Canonical grammar

`grammar.ebnf` is the **single** grammar for AttoLang, canonical from
2026-12-22. It replaces the per-backend grammars (e.g. the Java
`docs/grammar.ebnf` v0.6 and the Rust browser compiler's admitted-subset
table) as the authority; those remain as backend-specific admission
records until they are generated from or conformance-checked against
this file.

Rules:

- A backend must accept every production it claims to support, and
  must reject every other production with a diagnostic. Silent
  approximation is a conformance failure.
- `TARGET` productions are ratified spellings. Backends accepting a
  different spelling must reject the target form until they conform.
- `OBSERVED` productions record what current backends accept; the
  target spelling wins when they differ.
- Changes to this file require a dated decision in
  [`../decisions/`](../decisions/) and a conformance obligation in
  [`../conformance/`](../conformance/).
- **The grammar must not lag the spec** ([decision 2026-12-26](../decisions/2026-12-26-grammar-tip-sync.md)).
  A spec change that introduces or renames surface syntax adds or updates the
  productions in the same PR, marks them `TARGET <date>` with a citation, and
  regenerates [`spec-coverage.json`](spec-coverage.json) with
  `node tools/generate-grammar-coverage.mjs`.
  `tests/grammar-spec-coverage.test.mjs` fails when a document under
  `spec/`, `language/` or `decisions/` is neither mapped nor classified in
  [`spec-no-syntax.json`](spec-no-syntax.json). That file also lists the
  documents nobody has compared with the grammar yet; the list may only
  shrink.
- `tests/grammar-acceptance.test.mjs` runs the grammar on examples from the
  spec. Add a row when you change an operator, a statement form or a rule
  about what must be rejected.
- Keep every existing production name ([`production-names.json`](production-names.json)):
  backend claims in `conformance/backend-grammar-conformance.json` reference
  them.
- The grammar is not a conformance claim. Guest execution evidence is
  tracked in `conformance/` and `atto-platform-conformance`.

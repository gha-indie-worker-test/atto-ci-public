# Decision 2026-12-22 — Grammar parser generation deferred; interim CI check

**Status:** Normative from 2026-12-22. Defers generated parsers from
`grammar/grammar.ebnf`; defines the interim conformance gate that
applies until generation lands.

## Rule

1. **No generated parsers yet.** Backends do not generate parsers from
   `grammar/grammar.ebnf` in this phase. Each backend keeps its own
   parser, and must claim its admitted subset explicitly in
   `conformance/backend-grammar-conformance.json`.
2. **Interim gate (CI, enforced now).** `tools/check-grammar.mjs`
   validates that `grammar/grammar.ebnf` is well-formed: the start
   symbol `source_file` is defined, every referenced nonterminal is
   defined, no production is defined twice, and delimiters balance.
   `tests/grammar-conformance.test.mjs` additionally verifies that
   every production a backend claims exists in the grammar and that
   every backend in `docs/backend-supported-subsets.md` appears in the
   conformance file exactly once.
3. **Claims are not evidence.** A claimed production is a statement of
   intent. It becomes conformance only when guest execution on the
   exact head is recorded in a `conformance/` obligation. All backend
   grammar claims start `NOT_VERIFIED`.
4. **Generation trigger.** Parser generation is unblocked when (a) the
   grammar has a stable, versioned release, (b) at least one backend
   passes the negative conformance suite against it, and (c) a dated
   decision supersedes this one. Until then, a backend that accepts a
   production outside its claimed subset, or rejects one inside it
   without a diagnostic, is non-conforming.

## Conformance

Obligations: `conformance/grammar-v1.json` (grammar well-formedness
and backend-claim integrity). Negative obligations: a backend claiming
a production that does not exist in `grammar/grammar.ebnf` fails CI.

# Draft: tooling syntax/semantic agreement

A proposed tree-sitter-atto grammar is a lossless tooling view, not an authority for language validity. Compiler syntax and semantic rules remain normative in atto-spec. A recovered CST can contain ERROR or MISSING nodes and must not certify executable source. Preserve UTF-8 byte offsets, comments and original tokens; normalize only via an explicit format operation.

## Observable agreement
For a versioned source corpus, independently compare compiler syntax admission (not type acceptance), token spans and stable construct identifiers against grammar results. Unsupported profiles remain explicit. Compare incremental parse after an edit to a clean parse of the resulting bytes; invalid input may produce partial trees, never silently pass admission. Include Unicode, nested comments, ownership bang operators, actor declarations, incomplete blocks and ambiguous constructs, with fixtures drawn from the current spec rather than invented syntax.

## Boundaries
Do not require a common parser for independent compilers. Grammar version and corpus SHA are mandatory in published compatibility claims. Proposed grammar repository: tree-sitter-atto; first search all accessible existing grammars before provisioning. Acceptance: independently executed syntax corpus and edit replay, exact-head receipts. This document proposes a contract, not new syntax or implementation readiness.

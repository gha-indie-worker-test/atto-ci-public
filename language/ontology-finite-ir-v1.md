# Finite ontology interchange IR v1 (candidate subset)

Status: proposed exact-byte finite positive closure subprofile of [ontology guardrails](ontology-guardrails-v1.md). This is not the full Ontology IR, a trusted fact snapshot, a proof receipt or an authorization format. Compiler and guest support NOT_EXECUTED.

## Framing and limits

A document consists of the exact ASCII header `ATTO-ONTOLOGY-FINITE/1`, LF, and zero or more LF-terminated records. No CR, BOM, spaces, blank lines, comments, escapes, optional fields or unknown tags. Only ASCII bytes 0x21..0x7e and LF are legal. Input limit 65536 bytes, 512 records, 1024 bytes per record (not including LF), arity at most 8 and at most 8 body atoms per rule. Empty document after the header is legal. Raw byte acquisition must itself be bounded. Exceeding limits is indeterminate (never success); other malformed input is invalid. If multiple defects exist, the diagnostic priority is not portable. Both errors have no partial successful document or authorization result.

Record order: C, R, F, Q; within each tag strictly increasing full ASCII byte lexicographic order. No duplicate lines. Record fields are separated by literal vertical bars; atom terms by commas. No empty fields. Identifier regex ASCII [A-Za-z0-9_][A-Za-z0-9_.:-]{0,63}; variable regex ASCII [?][A-Za-z_][A-Za-z0-9_]{0,62}. Identifier equality is exact case-sensitive byte equality. The first term in an atom is its relation ID, the remaining terms are ordered arguments.

- C|constant-id|type-id: one declaration per constant ID. Type labels are nominal, with no subtype inference in this profile.
- R|relation-id|type-id...: one declaration per relation ID. Zero-arity relation has just its ID.
- F|relation-id|constant-id...: ground fact, declared relation and constants, exact argument count and types.
- Q|rule-id|head-atom|body-atom...: one declaration per rule ID. Every atom uses declared relation and exact signature. Variables have one consistent type per rule; all head variables must occur in the body. Zero body is legal for a ground head. Positive recursion is allowed. No negation, existential variables, executable hooks or network fetches.

Canonical encoder for validated typed data sorts all record lists by ASCII bytes, rejects duplicate facts/IDs, and preserves body order and variable spelling. Rule ID, body order and variable spelling are part of **representation identity**, not a promise of logical equivalence modulo renaming or join reordering. Producer-side validation is mandatory before export; the reference encode helper accepts already-validated input. Consumers must reject noncanonical wire, not silently normalize it. Canonical bytes are the digest preimage: SHA-256 over the entire byte sequence including the version header and final LF; the header domain-separates this format. Hex representation uses 64 lowercase digits. No digest alone authenticates an issuer, grants a capability or proves facts true.

## Semantics and integration

On successful decoding the typed facts/rules may be passed to the bounded positive closure evaluator. This format intentionally omits ontology imports, provenance, disjointness, completeness, constraints and capability state: **not eligible for authorization**. Future profiles must use a different version/profile identifier and cannot silently reinterpret these bytes. Keep rule identity separately when adapting to closure-only evaluators. All results must be independent of input record order before canonical serialization, with exact wire order required on input. Work/resource accounting and proof binding are separate contracts.

[Reference decoder/round-trip tests](../verification/formal/ontology-finite-ir-v1.mjs) exercise 512 graph encodings, 512 permutation checks, malformed and budget cases; host-model scope only. Backend decoders need independent byte-level tests and exact-byte receipts before claiming format parity.

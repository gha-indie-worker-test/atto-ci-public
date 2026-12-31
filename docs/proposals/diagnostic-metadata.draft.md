# Compile-time source metadata and deterministic scope cleanup

Draft; NOT_EXECUTED.

C++ source_location and scope_exit inspiration. Reuse existing defer and error semantics; define source metadata retention, path redaction, macro expansion provenance, cleanup ordering and failure policy. No mandatory stack capture or new cleanup syntax. Test early exit, failed initialization, nested scopes and reproducible builds.

Require positive and negative guest fixtures, explicit profile support and exact-head evidence. No new syntax approved by this draft.

Tracking: https://github.com/atto-lang/atto-spec/issues/890

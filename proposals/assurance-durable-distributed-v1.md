# Durable actors and partial failure

DRAFT work package for #965. Existing normative contracts remain authoritative.

Extend #940/#955/#938; specify checkpoint/fork/migrate, fencing, deduplication and unknown outcomes; test lost replies and stale primaries.

Acceptance: map exact canonical and legacy diffs, add positive/negative guest fixtures and formal obligations, verify exact-head cross-backend evidence. Preserve full AOT, automatic zero-GC reclamation, stackless continuations and actor isolation. NOT_EXECUTED.

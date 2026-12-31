# Pointer provenance and bounded stack allocation contracts

Draft; NOT_EXECUTED.

Derive alias facts from checked ownership; distinguish address from provenance, validate alignment and lifetime, prevent stack escape across suspension, and require explicit unsafe boundaries. Define stack budgets with recursion and target assumptions. Test lifetime rejection, zero-length views, stack budget exhaustion and target-specific layout.

Acceptance: positive and negative guest fixtures, explicit unsupported profiles, bounded proof assumptions and exact-head execution evidence. No new syntax approved.

Tracking: https://github.com/atto-lang/atto-spec/issues/894

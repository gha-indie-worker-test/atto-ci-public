# Native multiversioning and binary-size optimization evidence

Draft; NOT_EXECUTED.

Audit existing target profiles and tree shaking. Specify CPU feature dispatch with portable fallback, dead-code elimination preserving reflection and hot-loading roots, deterministic compile-time hashing with collision handling, and linker-section placement. Compare optimized/unoptimized guest behavior, binary size and dispatch selection; record exact target and compiler SHA.

Acceptance: positive and negative guest fixtures, explicit unsupported profiles, bounded proof assumptions and exact-head execution evidence. No new syntax approved.

Tracking: https://github.com/atto-lang/atto-platform-conformance/issues/2321

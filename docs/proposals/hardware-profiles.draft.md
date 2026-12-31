# Freestanding hardware access and cache-aware execution profiles

Draft; NOT_EXECUTED.

C volatile and freestanding inspiration: typed MMIO capabilities, explicit device ordering distinct from atomics, target-gated prefetch, cache-line alignment, interrupt-safe subset, startup/linker contracts. Unsupported targets diagnose rather than emulate hardware guarantees. Test mock device ordering, layout, freestanding link and target gates.

Preserve actor isolation and core/alloc/std layering. Mini inclusion requires explicit profile review. Record exact-head guest evidence and bounded proof assumptions.

Tracking: https://github.com/atto-lang/atto-spec/issues/884

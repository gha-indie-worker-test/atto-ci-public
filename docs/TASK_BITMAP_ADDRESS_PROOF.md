# Task-frame bitmap address proof (reference)

The Rust/Wasm producer #1214 uses a fixed 1 MiB memory, reserves its final
16 KiB, and uses a bit for each 8-aligned candidate address:
byte = 0xfc000 + (offset >> 6); bit = 1 << ((offset >> 3) & 7).
The allocation helper limits all task-module bump allocations to 0xfc000;
frames are 552 bytes. The QF_BV proof checks exact 32-bit arithmetic, including
injection, in-bounds metadata access, single-bit marking, preservation of
other bits, and non-overlap of bump allocations with metadata. Three SAT
controls exhibit byte-only aliasing, missing alignment, and old-limit overlap.

This model assumes the allocation-start bit is marked only by the allocator,
metadata is initially zero, and no arbitrary writes or concurrent lost updates.
It proves neither code-generation refinement nor external-host isolation,
cross-actor authentication, actual WCET, nor language-level cancellation.
The independent compiled guest suites remain necessary evidence.

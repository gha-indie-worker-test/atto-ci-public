# Zig systems and compile-time contracts

Proposed, not ratified. Tracks #880; coordinate #866–869.

Allocator injection carries lifetime/domain and failure contracts. CTFE is deterministic, bounded and rejects forbidden effects; type/value parameters specialize without semantic changes. Error unions and cleanup guards preserve exactly-once obligations on success/error/cancel. Arbitrary-width integers and packed layouts specify overflow, alignment and endianness. Cross-target ABI, C headers, sysroots and linking require executable qualification. Typed build graphs track inputs and cache keys; failing allocators exercise partial initialization. Freestanding profiles omit unused runtime facilities without weakening ownership.

Qualification: positive and negative executable cases, stable diagnostics, target matrix, formal obligations and exact-head receipts. Preserve existing syntax until reviewed. NOT_EXECUTED.

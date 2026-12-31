# Heap reference encoding v1 — geometry-only shared corpus

Two intentionally distinct ABI labels: direct-byte-offset32 (word = byte offset; zero reserved; max exclusive region end 2^32) and scaled8-plus1-ref32 (word = offset/8 + 1; zero reserved; max exclusive region end (2^32-1)*8). A valid scaled offset is aligned to eight bytes. Raw direct-offset geometry alone imposes no type-specific alignment; the typed access must separately validate its own alignment.

TSV integers use exact decimal strings including out-of-range controls. A backend adapter must parse without narrowing and compare accepted offset as a widened integer. GEOMETRY_OK means only the encoding and interval are representable and inside the supplied region. It never authorizes dereference, allocation or cross-actor access. Separate verified allocator metadata must establish identity, allocation extent, generation, live ownership/loan and alignment. Neither encoding is a native pointer or a capability. Actual configured capacities can be smaller.

Inventory: 2496 rows, 338 GEOMETRY_OK, 2158 REJECT. Independently generated with widened endpoint arithmetic and cross-checked using subtraction bounds. This is reference-level evidence, not backend parity.

Adapter targets: Rust, Java, LLVM, Forge, Cranelift, .NET, Wasm and JS. Compare geometry outcomes separately from allocator-level and compiled guest tests. Do not silently relabel an existing backend's Ref32 representation.

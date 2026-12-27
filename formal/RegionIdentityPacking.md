# Region identity packing (HOST_ONLY)

Exact 64-bit layout used by Java ReusableLongStateRegion: one type tag, 23 domain bits, 24 generation bits, 16 slot bits. The proof checks bitvector injectivity, disjoint pin/scalar tags, exact decoding and monotone nonfinal generation increment. The maximum bit pattern is an encoding witness, not an admitted live handle. Omitting tags/domains or wrapping the generation produces witnesses. This is arithmetic only, not allocator refinement, authority authentication or proof of native memory ordering.

Exact local Z3 run on blob b8d7e5828165fde34ea6f17685b4fd5e21922a6b: eight UNSAT and four SAT checks. Run z3 -smt2 formal/RegionIdentityPacking.smt2. Backend guest qualification unchanged.

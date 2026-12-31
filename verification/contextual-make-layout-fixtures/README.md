# Contextual value construction: fixed scalar layouts

Companion to atto-source.rs#856, atto-spec#310 and existing layout conformance #71.
These are target fixtures, not a backend admission certificate. The two positive
fixtures must return 5 through real compiled execution. Rust/Wasm, LLVM,
Java/GraalVM Native Image, .NET NativeAOT, Forge, Cranelift and JS are all
NOT_EXECUTED for this pair at creation.

## Mathematical model (uniform 8-byte fields)

Let n be logical row count, f > 0 the number of fields, w > 0 the lane width,
0 <= i < n and 0 <= j < f. In units of 8 bytes, define
A(i,j)=i*f+j, S(i,j)=j*n+i and
B(i,j)=floor(i/w)*f*w+j*w+(i mod w).

Euclidean division gives unique row/field pairs for A and S (for n > 0).
For B, first divide by f*w to recover the block, then by w to recover
the field and lane. Reconstruction gives i=block*w+lane. Hence B is
injective on valid coordinates. Its range is strictly below
ceil(n/w)*f*w: the block is below ceil(n/w), and j*w+lane < f*w.
The case n=0 has no active coordinates. Multiplying by 8 preserves
disjointness and alignment. An explicit logical i<n check is essential;
the inverse on physical padding is not evidence of a live element.

This argument assumes nonoverflowing arithmetic, uniform i64 fields,
and exclusive destination ownership. It establishes neither allocation
failure handling nor compiler correctness. Compiler proof obligations
include checked arithmetic before narrowing, nominal identity rather than
field-shape guessing, exactly-once initialization, source-order evaluation,
one destination allocation, no intermediate row allocation, and no escaping
mutable view. No general new/reference semantics or zero-GC claim.

Run `node verification/contextual-make-layout-model.mjs` for a bounded
exhaustive reference check of constructor shape/nominal admission, layout
injectivity, bounds, source order and negative controls. This is not an SMT
proof or compiler differential. The algebra above is independent of bounds
but applies only to the stated mathematical model.

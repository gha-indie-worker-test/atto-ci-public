# Closed Result<i64,i64> representation reference

This model addresses the concrete LLVM C++ stdlib regression found in
atto-source.llvm's native_atto_libraries_v1 qualification (25/26). The native
parser deliberately rejects Result<T,E> until tagged-value lowering exists.

The 65-bit SMT value is only a mathematical product of a variant bit and the
full 64-bit payload; it is not an ABI, packed machine representation, layout
requirement or decision about general Result<T,E>. Both variants must support
the complete signed i64 payload domain without collisions. An implementation
must guard projection by variant, preserve the selected value of Result.or,
and convert Err to absence rather than success. Canonical zero payload for
abstract None is a model convention, not a requirement on physical padding.

The SMT file proves ten universal bitvector obligations by checking for
counterexamples and includes five SAT controls for weakened operations.
The JavaScript replay independently enumerates the reduced eight-bit domain.
No compiler refinement, ownership/must-use proof, exception semantics, or
actual LLVM guest execution is asserted. Keep current native rejection until
typed construction, guarded projection, call ABI, lowering and actual guest
qualification are implemented.

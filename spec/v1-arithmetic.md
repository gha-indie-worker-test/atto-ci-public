# Proposed v1 integer arithmetic extension

Status: experimental, implemented in the reference toolchain and both native backends. Version 0 remains unchanged.
Version 1 uses header ATAB followed by byte 1. Existing opcodes retain semantics.

| Opcode | Operation |
|---|---|
| 03 | i32.sub |
| 04 | i32.mul |
| 05 | i32.and |
| 06 | i32.or |
| 07 | i32.xor |

Each operation pops rhs then lhs and pushes one i32. Subtraction and multiplication are modulo 2^32. Bitwise operations operate on the 32-bit representation. No signed overflow traps for these operations. Stack underflow is rejected before lowering. Existing module size and stack limits remain.

LLVM uses sub/mul without nsw or nuw, and and/or/xor. Cranelift uses isub/imul/band/bor/bxor. No interpreter or JIT required.

Qualification: independently validate version/opcode compatibility, test operand order, zero, all-one bits, signed extremes and wrapping, compare native execution on both backends against Rust wrapping arithmetic. Version 0 must reject new opcodes. Unknown versions fail closed.

Division, shifts, memory and control flow are deferred to separate proposals.

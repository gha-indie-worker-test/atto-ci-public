# Proposed v2 integer profile
Status: experimental, implemented in both native backends. Header version 2 inherits v1. Older versions reject new opcodes.
All binary operations pop rhs then lhs, push i32.
08 div_s; 09 div_u; 0a rem_s; 0b rem_u.
Zero divisor traps for all four. Signed division MIN/-1 traps; signed remainder MIN/-1 returns zero. Signed quotient truncates toward zero. Unsigned operands use their bit patterns.
0c shl; 0d shr_s; 0e shr_u; 0f rotl; 10 rotr. Shift/rotate count is rhs & 31.
11 eq; 12 ne; 13 lt_s; 14 lt_u; 15 le_s; 16 le_u; 17 gt_s; 18 gt_u; 19 ge_s; 1a ge_u. Comparisons return canonical 0 or 1.
## Native trap ABI
Checked entry ABI via `atto_entry_checked`: status return i32 (0 success, 1 divide by zero, 2 signed division overflow), result through trusted caller-provided output pointer. On trap output remains untouched. Existing v0/v1 entry ABI remains unchanged. No host signal or process abort is a valid guest trap implementation. The pointer is not guest-accessible.
LLVM must branch around invalid division before evaluating it, with signed remainder widened to i64 for MIN/-1; never rely on poison or undefined behavior. Cranelift must likewise explicitly guard arithmetic and return the same status. Mask shift counts before lowering. No interpreter.
## Qualification
Native differential tests must cover zero divisors, MIN/-1, negative operands, unsigned high bits, shift counts 0/31/32/63/-1, canonical comparisons, unchanged output on trap, and version rejection. No safety claim until both backends pass.

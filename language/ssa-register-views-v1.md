# Restricted target register-root profiles v1

Draft; follows typed transfer #612 and Rust #1706. Model disjoint whole roots rather than allocating subregister views. Restrict x86-64 SysV GPR roots to 0,1,2,6,7,8,9,10,11 (architectural encoding numbers) and vector roots 0..15; AArch64 GPR roots 0..17 and vector roots 0..7,16..31. Exclude stack/frame/link and callee-saved or platform-reserved roots. No calls, ABI preservation, complete native allocation or code encoding claim.

Profile assignments are injective within each bank, include exactly the admitted abstract capacity, and reserve any temporary as a distinct root from all assigned roots. Every view of one root conflicts conservatively. x86 permits low 8/16/32 and whole 64 GPR views, AArch64 W/X views; vector scalar-64 and whole-128 views conflict. No high-byte views, independent lanes, flags or wider SIMD admitted.

Boolean register moves use canonical whole-GPR payloads. Boolean loads zero extend the byte, stores read x86 low-byte or ARM W view and write exactly one byte. Int transfers use whole GPR; floating transfers preserve scalar bits while reserving the entire vector root. Actual upper vector contents are outside the model. Before target mapping, validate all upstream SSA, allocation, edge, frame and transfer certificates. Temporary presence is a requirement for any transfer that needs it, not authorization for an overlapping register.

formal/ssa-register-views-v1.smt2 exact blob 18e044ec5cc1ce5a7bfbbe3abbf462039b560e5b executed with Z3 4.13.3.0: six UNSAT obligations and two SAT controls. Bitvector semantics for low-byte overwrite, zero-extension, low-word writes and canonical Boolean payloads; not a mechanized proof of actual target opcodes or complete alias mapping.

Native x86 reference exercises byte overwrite, zero-extending byte loads, byte stores and 32-bit zero-extending writes: 265216 checks in each strict and ASan/UBSan build. AArch64 reference assembled to an ELF object only; no ARM execution. No actual Atto guest code was generated. Rust candidate tests remain unexecuted.

Next: qualify Rust, verify actual target-specific instruction operands and encoding, model prologue/epilogue and calling convention, integrate ordinary SSA operations and execute emitted guests.

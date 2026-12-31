# Candidate typed transfer lowering v1

Draft; follows #611 and Rust #1705. This is a restricted disjoint-cell transfer IR, not actual ARM64/x86-64 instruction encoding, a target ABI, or register-subview semantics.

Inputs are verified SSA, allocation, selected-edge schedules, and frame certificate. Reconstruct payload kinds at each scheduled read from the current edge's live SSA state, updating the current kind of overwritten cells. Spill addresses come only from validated typed slots. A save or restore uses the validated frame scratch offset, with the width of the saved token. No untyped spill access.

Integer and floating banks have separate whole-register identities. Boolean payloads are canonical 0/1 and use one byte in frame storage; int and float preserve all eight bytes, including floating bit patterns. Reserve separate integer and floating temporary identities outside the allocatable banks. A temporary must be explicitly available for a frame-to-frame move.

A register-to-register transfer is MOVE; frame-to-register is LOAD; register-to-frame is STORE. Frame-to-frame lowers to LOAD into the appropriate reserved temporary followed immediately by STORE to the requested destination. Same-cell identities generate no operations. Each operation has an explicit payload kind, byte width and exact operands. A checker independently validates opcode shape, endpoints, width, bank, temporary availability and exact instruction consumption for each logical transfer; it accepts only schedules that correspond to the verified original CFG edge. Execute only after branch selection.

## Refinement and limits

For a disjoint logical transfer, the one-instruction forms preserve the requested payload by definition of the abstract primitives. In the two-instruction form, the load places exactly that payload into the exclusive temporary; the following store consumes the same value and writes exactly the destination width. The source and all other allocated storage are unchanged. This is a composition argument for the model, not a proof that a target machine encodes or executes those primitives correctly.

The SMT model formal/ssa-typed-transfer-bytes-v1.smt2 has exact Git blob 5b73f41966a7e9010d5b134e322b3472ab530b33. Executed with Z3 4.13.3.0: five UNSAT obligations (64-bit payload preservation, source preservation, non-destination byte preservation, single-byte payload preservation, adjacent-byte preservation), two SAT negative controls (oversized byte transfer and truncated word transfer). Scope: 256 byte-address array, aligned disjoint eight-byte regions, byte and word transfer semantics; no general target register alias proof.

Independent JavaScript byte-state oracle in JS #944 exercised 9,408 configurations with 2,784 accepted, 6,624 rejected, 288 frame-to-frame cases and 4,800 rejected defective schedules. This is model execution, not production compiler or guest execution.

Next gates: explicit target register alias sets, subregister write effects, platform-specific reserved scratch selection, target instruction encodings, ordinary SSA definitions and terminators, prologue/epilogue, actual compiler guests, and exact-head executed CI. No native code emission claim.

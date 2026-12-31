# Candidate SSA phi-aware liveness v1

Status: draft. Pure scalar typed SSA only. See Rust #1694 (stacked on #1675), formal/ssa-phi-liveness-v1.smt2 and contracts/ssa-phi-liveness-v1.json.

## Contract

For each block B, D(B) includes simultaneous phi results and all ordinary definitions; U(B) contains ordinary instruction and terminator uses not preceded by a definition in B. Phi incoming operands are not destination-block uses. P(B,S) contains all incoming operands on edge B->S, including operands of dead phi results while lowering still materializes their copies.

E(B,S) = I(S) union P(B,S)
O(B) = union of E(B,S) over successors S
I(B) = U(B) union (O(B) minus D(B))

I is before phi definitions, O excludes terminator-only uses. Instruction-point sets start after the phi definitions and are computed backwards starting with O union terminator operands, killing each result and generating its operands. All sets are sorted by unsigned SSA ID for interchange; bit positions are backend-local. Current candidate Rust profile: <=128 blocks, <=128 distinct values, typed verifier admission; resource excess is rejected. Backend admission profiles may differ; fixture acceptance and normalized set equality are separate from guest execution parity.

## General finite-lattice argument (mathematical, not mechanized)

For finite V and B, the product of powersets ordered by inclusion has bottom empty and height at most |B|*|V|+1. Each local transfer is monotone because union and difference with a fixed kill set are monotone. A fair round-robin in-place iteration from bottom is ascending: each updated component is recomputed from a state no smaller than the state at its previous update. Each nonstable sweep adds at least one new (block,value) membership, so at most |B|*|V| nonstable sweeps and one stable sweep are needed. In a stable sweep all equations hold. Every fixed point is an upper bound throughout iteration (induction on individual updates), so the result is least. For each value, membership of the least solution is reachability of a local upward-exposed use or non-killed edge use along a path with no intervening kill; this follows from finite path unfolding. This argument concerns the mathematical recurrence, not the Rust implementation or physical-register semantics.

## Verification evidence

Z3 4.13.3.0 executed against proof blob cde42ea737a53d56ddcdab8538dabe7c67d5896c: seven UNSAT obligations and two SAT negative controls. The model covers 128-bit local transfers and three-node single-value synchronous closure, simple path equivalence and minimality. A separate executable enumeration of abstract three-node single-value graphs (19,683 directed edge configurations, including self-loops and optional edge uses, times 64 use/kill combinations) passed 1,259,712 cases and 7,558,272 live-in/out oracle comparisons. All three named fixtures were checked against independent per-value graph reachability and instruction-point transfer. No compiled Rust run or other backend execution claim.

## Backend rollout

Rust: use as reference liveness metadata; LLVM and Cranelift: compare normalized SSA liveness before native IR lowering; Java and .NET: compare CFG/SSA value sets before local-slot/frame lowering; Forge: compare preallocation metadata; Wasm/Wasmtime: compare pre-structured-control metadata then qualify emitted guests; JS: compare typed CFG before emission. Each backend needs executed exact-head fixture results, negative admission cases and guest parity separately.

## Allocation boundary

Dead phi destinations still written by current lowering may clobber other live values even if not live themselves. Physical allocation must model every actual write, edge scratch, register aliases, terminator uses and call clobbers. This contract does not authorize coalescing, spilling, stack reuse, instruction emission, ownership/cleanup or suspension lowering.

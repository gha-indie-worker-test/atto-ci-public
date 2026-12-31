# Proof-guided heterogeneous parallel regions v1 (Pia-inspired)

Status: PROPOSED / NOT_EXECUTED. This is a design-review draft, not accepted grammar, a runtime ABI, or evidence of any compiler/GPU support. Preserve existing actor, DOP, explicit suspension, ownership/effect and AOT contracts; no new mandatory keyword is proposed.

## Motivation and scope

Pia demonstrates proof-checked per-iteration ownership, collective publication and CPU/GPU execution, and its execution ADR connects fork/join to a sequential specification. Adopt the ideas rather than its syntax or runtime. The companion Par-inspired protocol proposal handles communication independently of arithmetic proof. Existing Java GPU integration PR #1435, LLVM GPU provider PR #753 and CPU/GPU region PR #370, and atto-formal-verification PR #2 are complementary candidates; reconcile their IR/evidence before ratification, not replace their code.

## Proposed abstract contract

A typed parallel region takes an immutable input view, a finite index domain D, explicit placement and an effect-checked worker; partitioning must cover D exactly once. Each worker obtains a scoped exclusive output footprint W(i), read footprint R(i), and no transferable mutable actor state. Prove for distinct concurrent i,j: W(i) ∩ W(j) = ∅ and W(i) ∩ R(j) = ∅, except reads of an immutable snapshot or a separately specified synchronized operation. Allocation/offset arithmetic is checked, including strides, zero-length and ragged tiles, aliases, overflow and overlapping subviews. No proof may rely on distinct variable names alone. Runtime guard alternative: validate concrete extents/footprints before any work starts; unknown or failed proof/guard rejects admission, not silently executes unsafely.

Offer library-level map, zip, scan, reduce, stencil, tiled matmul, task farm and bounded pipeline first. An ordered reduction preserves the specified tree/order; reassociation requires associativity and identity for the actual typed operations, unordered also commutativity. Checked integer addition can fail at intermediate nodes even if the final mathematical sum fits; prove all intermediate bounds or preserve reference ordering/error behavior. IEEE floats are not generally associative: default to declared deterministic order and precision/rounding; relaxed policies require explicit opt-in and a specified numerical comparison including NaNs, infinities and signed zero. Empty reductions require an identity.

A collective has explicit scope (worker group, block, grid or host), phase and participant set. Every participating lane reaches the same dynamic collective sequence, including loops, or the verifier rejects it. Publication makes writes visible only within the appropriate memory scope after the required synchronization. Cross-block communication requires a separate launch/event or supported cooperative mechanism with admission checks; a block barrier is not a grid barrier. Double-buffered stencils use immutable prior-phase input. No divergent barrier, early-return lane or cancellation path may strand peers. No arbitrary device-side actor mailbox waits or blocking host calls.

## CUDA and portable accelerator execution

Use a backend-neutral typed region/partition IR and separately lower to CPU threads/SIMD, CUDA (NVPTX or other supported AOT path), and future HIP/Metal/WebGPU providers. CUDA-specific launch geometry, shared-memory budgets, warp collectives, stream/event ordering and device capabilities are explicit provider contracts. Unsupported device features are typed errors, never pretend-success. Default strict placement fails if CUDA unavailable; CPU fallback is allowed only if explicitly requested and meets the same semantic contract. An actor may submit device work only with scoped device capability and bounded quotas. Host launch is not completion; a suspending join/await must remain explicit in Atto, and no mutable loan/actor-state guard crosses it unless a separately proven rule permits it.

Model buffer authority as host-owned -> device loan in flight -> completion fence -> host-owned (or poisoned/retired). DMA, stream and event lifetimes pin allocation and context identity. Read/write leases must not overlap incompatibly across streams, actors or host access. Cancellation is a logical outcome, not a hardware fence; quarantine buffers until actual retirement, reject stale/duplicate completion by operation and incarnation identity, never release them merely because an actor timed out or restarted. Device fault yields typed failure or poison; no partially initialized success buffer. GPU work may be nonpreemptible and has no hard-real-time guarantee without separate evidence.

## Formal obligations and evidence

- P1: partition coverage and bounds; P2: noninterference by footprint proof; P3: phase-uniform collective trace and memory visibility; P4: observable refinement to sequential reference under declared arithmetic/failure policy; P5: exactly one terminal outcome and physical retirement before reuse; P6: capability and quota admission; P7: explicit suspension and AOT/no dynamic codegen for sealed profiles.
- Use symbolic SMT for affine disjointness and overflow; inductive invariants for loops and reductions; model-check bounded cancellation/fence/restart interleavings; translation validation of region IR to device code. Solver UNKNOWN or timeout is not a proof. Proof certificate binds exact IR, assumptions, target memory model and tool version. Independently review any trusted primitive or assumption.
- Test identical source and inputs across supported compiler targets; capture compiler commit/tree, fixture hash, toolchain, device/driver, capability and actual execution. Distinguish CPU oracle, host model, offline GPU IR/PTX compilation, emulation and physical GPU execution. None substitutes for another. Track NOT_EXECUTED, UNSUPPORTED, FAIL and PASS independently. No certification from zero-step CI.
- Initial examples: SAXPY with empty/ragged inputs, disjoint tiled writes, double-buffered stencil, ordered reduction and explicit nondeterministic reduction profile; negative controls include overlapping tiles, divergent barriers, invalid strides, missing device capability and premature buffer reuse.

## Decisions requested

Review library names and surface syntax separately from semantics; decide which proofs are mandatory, explicit guarded admission policy, numeric relaxation annotations, and supported provider feature tiers. No automatic/hidden suspension or actor-wide implicit parallelism. Do not ratify this draft merely by merging a host test.

## References

- Pia tour: https://pia-lang.dev/tour/ (parallel spread and collective rules)
- Pia execution ADR 106: https://pia-lang.dev/adr/0106-senders-and-receivers/
- NVIDIA CUDA programming guide: https://docs.nvidia.com/cuda/cuda-programming-guide/index.html
- Atto existing contracts: ../spec/23-effects-and-lifetimes.md, ../language/reference-capabilities-v1.md, ../language/typed-task-payload-sync-v1.md, ../formal/specification-refinement-obligations-v1.md.

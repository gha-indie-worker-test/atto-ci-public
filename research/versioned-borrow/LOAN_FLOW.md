# Versioned snapshot loan flow — compiler integration proposal

Status: research-only, non-normative. See VB05, VB09, VB10 and VB04 in QUALIFICATION.md.
Do not enable implicit versioned borrowing or alter ordinary borrow rules.

## First compiler slice

Use a lexical, affine snapshot guard. A guard is bound to a storage identity and immutable
published generation. Acquiring it produces a loan identity; the runtime must have pinned
and validated that generation before any payload access. Copying, returning, capturing,
storing, sending, or otherwise escaping the guard is rejected. Returning an independently
owned scalar copied from the snapshot is allowed. An explicit retirement after the last
physical access releases exactly one pin. Cancellation requests alone do not retire a loan.
Reject suspension while a guard is live in this initial profile, including exceptional
control-flow and transitive calls that may suspend. No user-facing syntax is chosen here.

## Typed CFG witness

loan_flow_contract.mjs checks a deliberately restricted independent abstract CFG:
- acquire(loan, owner, generation), use(loan, owner, generation)
- cancel(loan), retire(loan), escape(loan), copy(loan), suspend
- explicit successors (including exceptional/cleanup successors)
- exact incoming loan-state equality at joins; unknown/unsupported events reject
- reachable terminal blocks must have no live loans

Owner and generation are symbolic identities, not runtime numeric values. Loan IDs are
single-use throughout the analyzed execution path. No phi nodes, guard moves, reborrows,
loop-carried new loans, interprocedural inference, automatic last-use analysis, alias
analysis, exceptional-edge discovery, or real runtime pin operation are implemented.
The witness assumes the input CFG and events are complete; a real compiler must derive
them independently from typed instructions and cannot trust an externally supplied
loan census. The model does not prove eventual retirement on nonterminating paths.

Run: node research/versioned-borrow/loan_flow_contract.mjs

The witness has 25 cases (7 accepted, 18 expected rejections). It is neither a guest
fixture nor a production verifier. A backend must never treat witness success as support.

## Backend admission and required evidence

| Target | Initial implementation and evidence |
| --- | --- |
| Rust | Authoritative typed CFG/LoanId integration; compile actual source positive/negative cases, runtime pin validation and physical retirement |
| LLVM | Verify typed loans before lowering; retain owner/generation identity; prove native pin/reuse ordering; actual native guest |
| Java | Verify typed loans before Truffle lowering; close guard on all normal/exceptional paths; prove JMM ordering; JVM and AOT guests |
| Forge | Native ABI/lifetime refinement and guest execution |
| .NET | Typed guard lifetime and Interlocked/Volatile refinement; CLR and NativeAOT guests |
| Cranelift | Typed guard lowering and native atomic ABI refinement |
| Wasm | Explicit shared-memory/threaded versus isolated profile; guest per profile |
| JS | No shared-memory claim on event-loop-only profile; worker-specific proof if supported |
| HDL | Finite counters, arbitration and clock domain contract |
| Other source backends | Explicit unsupported status until backend-specific evidence exists |

First agree surface syntax/API in atto-spec. Then derive the real typed-CFG loan census
using the common-source HIR/MIR contract and borrow-checker integration; check the census
against the actual compiler input, not a self-reported manifest. For each backend require
a pinned compiler source revision, actual positive guest result, negative compile result
with reason and source location, and independent observation of guard retirement. Require
separate evidence for weak memory, bounded resource exhaustion, and scheduler effects.

## Proposed guest cases (not yet source text)

1. Pin an old snapshot, publish a new two-field state, read the old snapshot unchanged.
2. Copy an owned scalar from the old snapshot and use it after retirement.
3. Return or capture a guard or reference derived from it: reject.
4. Suspend with the guard live (including a may-suspend helper): reject.
5. Cleanup on normal return and exceptional edge: release once, no premature reuse.
6. Cancel while guard remains physically live: cannot reuse the slot until retirement.
7. Reject wrong owner or stale generation; exhaustion fails closed.

No compiler supports these cases by virtue of this document.

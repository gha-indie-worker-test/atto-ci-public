# Runtime authentication gates v1 — CFI and pointer-authentication plans for unsafe code

**Status:** design plan (owner-directed 2026-12-13). This proposal records plans only: it amends no ratified contract, adds no grammar, and certifies no backend. All backend execution remains NOT_EXECUTED for this change. It proposes a third admission gate behind the two existing gates of [unsafe lexical proof boundary v1](../language/unsafe-blocks-v1.md) and gives concrete meaning to the "branch/CFI validation" that document already refuses to waive.

## 1. Motivation

Two industry precedents address the same residual risk AttoLang leaves inside `unsafe { }`:

- **Microsoft's control-flow integrity (CFI)** — Windows kernel and Clang/LLVM `-fsanitize=cfi`. Memory safety alone does not stop control-flow hijack: indirect calls, vtables, function pointers and return addresses are the exploit surface. CFI restricts every indirect branch to a *declared* target set, using type information as the cheap check. Forward edge = call targets; backward edge = return addresses.
- **Apple's pointer authentication (PAC)** — arm64e. Every pointer word is signed with a key plus a context modifier (owner, generation, return-address context) and authenticated **at use**. A forged, stale or corrupted pointer traps instead of silently misbehaving; a dangling pointer becomes a checked event, not undefined behavior.

Both are **runtime gates inside the unsafe zone**. Neither replaces the type system; both make residual risk loud and contained. [unsafe-blocks-v1](../language/unsafe-blocks-v1.md) already establishes the lexical gate and the authority/grant gate, already demands provenance-bearing `RawPointer<T>`, generation fencing, and "nonforgeable" grants — but its "branch/CFI validation" is referenced, never defined, and no per-dereference runtime check is specified anywhere. This plan closes both gaps.

## 2. The three-gate model and the containment layer

An unsafe operation runs iff all of the following hold:

1. **Lexical gate** (existing): marked `unsafe.memory` / `unsafe.ffi` / `unsafe.mmio` / `unsafe.intrinsic`, inside an admitted `unsafe { }` context, with the callee's `requires_unsafe` signature satisfied.
2. **Authority gate** (existing): independently validated, least-privilege, nonforgeable host grant — exact code/module binding, rights, region, actor, tenant, generation, lifetime, revocation.
3. **Runtime authentication gate** (new): the operation's invariants are re-checked **at use**, not only at entry — indirect-target checks (CFI-style) and pointer/handle authentication (PAC-style). Failure traps or raises a typed diagnostic; it is never silent UB and never a changed value.

Containment is a **separate layer**, not a gate: the TenantVM, isolate and process-boundary rules of unsafe-blocks-v1 ("never call native unsandboxed guest code a secure in-process TenantVM") contain bugs that survive all three gates. The division of labor must stay explicit in the spec so "safe" (static guarantees) and "secure" (admission plus containment) are never conflated: static gates (types, effects, borrows) → admission gates (lexical + authority) → runtime authentication gate → containment (TenantVM / process boundary).

Consequence, already implied by the existing fail-closed rule: an unsafe operation is admissible on a target **only where the runtime authentication gate exists** for its operation class. A target that cannot enforce it rejects the operation or runs it behind a separate process boundary.

## 3. Plan A — CFI for indirect targets and continuations

Atto's *safe* world already does target checking statically: sealed pipeline descriptors, canonical nominal declaration identity, compile-time dispatch tables, no runtime method discovery or reflection-driven dispatch ([27 AOT overloads and patterns](../spec/27-aot-overloads-nested-and-binary-patterns.md), [scalar colon-switch dispatch](../language/scalar-switch-colon-dispatch-v1.md)). The gap is at the unsafe/FFI boundary, where indirect branches have no declared-target check.

- **Forward edge.** Every indirect branch site in typed IR — FFI function pointers, host callbacks, closure ABI invocations, dynamically dispatched handles used inside unsafe — records an admitted target set: nominal type identity and/or declared ABI signature. A call whose target is outside the declared set is rejected at check time when statically known, and trapped at use when only runtime-known. Host callbacks must carry their declared signature; an unregistered or mismatched callback is a typed failure, not a jump into foreign code.
- **Backward edge — continuation integrity.** Atto's suspension makes the "return address" a heap-allocated continuation ([25 receive invocation stacks](../spec/25-receive-invocation-stacks.md), [general awaitable poll protocol](../rfcs/general-awaitable-poll-protocol.md)). The same authentication logic applies: a resumed continuation must authenticate its owning context, generation and grant state; a continuation of a cancelled, retired or migrated context must trap rather than execute. The existing rule that "custom implementations cannot forge scheduler handles" is the seed of this check; this plan generalizes it from scheduler handles to all backward-edge transfers, including cancellation and restart paths that reuse slots.
- **IR obligation.** Checked IR must preserve indirect-branch target evidence through optimization, inlining and codegen, exactly as unsafe-blocks-v1 requires for permission boundaries. A backend that erases the evidence fails closed with the existing `E_UNSAFE_UNSUPPORTED` family rather than emitting an unauthenticated indirect branch.

## 4. Plan B — PAC-style authenticate-at-use for pointers and handles

Atto already encodes identity as slot+generation pairs (`control_generation12_slot20_v1`, [collection storage contract](../language/collection-storage-contract-v1.md)) and rejects stale generations at admission points. PAC's lesson is different from a table lookup: make the check a **word-level invariant enforced on every dereference**, cheap enough to run per use.

- **Pointer authentication.** Every `RawPointer<T>` dereference in an unsafe region authenticates provenance (issuing allocation/domain/tenant), generation, bounds and initialization — the same four obligations the authority gate validates at entry, re-checked at use. A plain integer address, a pointer from the wrong actor or tenant, or a stale generation traps at dereference. This gives `E_UNSAFE_GRANT` a runtime counterpart instead of grants being check-once-at-entry.
- **Handle authentication.** The same rule extends to checked handles and closures crossing actor or continuation boundaries: an old-generation completion must not decrement, revoke or read a new occupant (already specified for channels and refcounts); this plan makes it a uniform per-use rule for all handle classes rather than a per-document special case.
- **Encoding vs side table.** PAC shows per-word tags are affordable in hardware. Atto should specify the *obligation* (authenticate per use) and leave the encoding (tagged words, side table, or hardware PAC where available) to each backend's profile, with the conformance matrix recording which targets meet it natively and which meet it in software.
- **No new syntax.** Authentication attaches to existing `RawPointer<T>`, handle and grant types. No new keyword, block form or annotation is proposed in this plan.

## 5. Plan C — per-target capability reporting

CFI and PAC are per-target hardware/ABI capabilities, not language features. Existing backends differ: LLVM can emit CFI sanitization and PAC on arm64e; Wasm has no pointers (the forward-edge check becomes typed `funcref` call checking, and bounds checks substitute for pointer authentication); Java and .NET carry their own type tokens and no PAC. Therefore:

- Each target reports the runtime authentication gate as `passed`, `failed`, `unsupported`, or `not_executed` per operation class (`unsafe.memory`, `unsafe.ffi`, `unsafe.mmio`, `unsafe.intrinsic`), with exact source and artifact SHAs and nonzero-step execution, per the existing reporting discipline.
- Conformance manifests gain a capability key for the gate so a profile can state whether unsafe admission on that target requires the hardware gate, a software-equivalent check, or rejection.
- A target that cannot enforce the gate rejects unsafe host execution or demotes it behind a process boundary; it never silently runs unauthenticated.

## 6. Staged rollout

Stages mirror the G0–G3 ladder of unsafe-blocks-v1 and grant nothing by themselves:

- **P0 — vocabulary and negative vectors.** Define the three-gate model, continuation integrity and authenticate-at-use in this proposal; land negative-first conformance fixtures (section 7) as target vectors. No compiler claim.
- **P1 — IR target evidence.** Typed IR records indirect-branch target sets and per-dereference authentication obligations; frontends emit diagnostics for statically mismatched targets. Source-only acceptance is not execution parity.
- **P2 — native gate tests.** Trusted-native profiles execute the gate under native sanitizers/CFI on LLVM-class backends, and software-equivalent checks elsewhere, with independently executed compiled guest fixtures.
- **P3 — hardware authentication profile.** arm64e-class targets may authenticate via hardware PAC where the ABI provides it; the profile is reported per target and never inferred from another target's result.

No stage automatically admits unsafe to TenantVMs; that rule is unchanged from unsafe-blocks-v1.

## 7. Negative-first conformance vectors (target only)

1. Forged plain-integer address dereferenced as `RawPointer<T>` — trap, typed diagnostic, no artifact on rejection.
2. Stale generation: pointer or handle used after its slot retired or its actor generation advanced — trap at use, not at creation.
3. Wrong-domain pointer: a pointer from another actor/tenant dereferenced inside an unsafe region — trap.
4. Host callback type mismatch: indirect call through an FFI pointer whose declared signature does not match the call site — rejected at check time when static, trapped when runtime-known.
5. Continuation resume after cancellation or retirement of the owning context — trap, no execution on an anonymous or dead logical stack.
6. Scheduler handle forged by a custom implementation — rejected, extending the existing awaitable-poll rule to all backward-edge transfers.
7. Unbounded bounds check elision: an optimized backend that erases a per-dereference check must be diagnosed, not silently accepted (ties to the [gradual verification](gradual-verification-v1.md) floor: a proof may eliminate a check only where failure is established impossible).
8. Unsupported target: a backend without the gate rejects the unsafe operation class before artifact emission, with `E_UNSAFE_UNSUPPORTED` or the eventual dedicated family.

Recommended diagnostic family (spelling tentative): `E_RUNTIME_AUTH` with sub-reasons `stale_generation`, `foreign_provenance`, `bounds`, `initialization`, `target_mismatch`, `continuation_dead`. Exact names reconcile with the existing `E_UNSAFE_*` families at ratification.

## 8. Non-goals

- No new syntax, keywords or block forms; no amendment of `unsafe-blocks-v1.md` until this plan is ratified and reconciled there.
- Runtime authentication does not make unsafe code safe, mint grants, waive ownership/effect checks, or extend lexical permission across suspension.
- No coupling to [gradual verification](gradual-verification-v1.md) policies: a verified program still owes the runtime gate inside unsafe regions, and an unverified program is not penalized outside them.
- No claim that any backend executes any vector above; all are target vectors until independently executed with exact artifacts.

## 9. Coordination anchors

Existing documents this plan reuses rather than forks: [unsafe lexical proof boundary v1](../language/unsafe-blocks-v1.md) (two gates, diagnostics, G0–G3), [capability declarations](../language/capability-declarations-v1.md), [collection storage contract](../language/collection-storage-contract-v1.md) (slot+generation encoding), [closure retirement lease](../language/closure-retirement-lease-v1.md), [channel send ownership](../language/channel-send-ownership-v1.md) (old-generation completion rule), [25 receive invocation stacks](../spec/25-receive-invocation-stacks.md) and [general awaitable poll protocol](../rfcs/general-awaitable-poll-protocol.md) (logical stacks, unforgeable scheduler handles), [27 AOT overloads and patterns](../spec/27-aot-overloads-nested-and-binary-patterns.md) and [scalar dispatch](../language/scalar-switch-colon-dispatch-v1.md) (static dispatch tables), [gradual verification v1](gradual-verification-v1.md) (check-elision floor), and the platform-conformance reporting discipline (`passed / failed / unsupported / not_executed`). Audit these exact implementations before extending; do not fork a competing authentication IR or ledger.
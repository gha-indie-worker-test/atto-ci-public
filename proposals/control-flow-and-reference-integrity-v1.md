# Control-flow and reference integrity v1

**Status: PROPOSAL / TARGET ONLY. No compiler, guest execution, hardware support or security certification is asserted.**

This is additive to [unsafe blocks](../language/unsafe-blocks-v1.md), [checked pointers](../language/pointer-aot-safety-v1.md), [pointer lifecycle](../language/pointer-slot-lifecycle-v2.md), [actor generations and upgrades](../spec/27-actor-heaps-stacks-and-hot-upgrade.md), and [fatal fault containment](../spec/28-fatal-fault-containment-evidence.md). It does not ratify a new source spelling, pointer family, ABI, or permission.

## Semantic floor

- An unsafe block authorizes only the lexical obligation gate for an explicitly admitted operation; the independent authority gate remains mandatory. All safe operations remain checked. The existing TenantVM restrictions remain unchanged. Unsafe neither implies unchecked execution nor grants additional rights.
- A callable reference is a typed, runtime/compiler-issued reference, not arbitrary address bytes. Preserve the existing callable type constructor and compatibility rules, including ownership, suspension, error effects and calling convention. The backend may erase metadata only when it proves equivalent behavior. Do not silently extend nominal type compatibility or introduce a new callable syntax.
- An indirect call or actor dispatch must have a legitimate target satisfying the call-site contract and applicable authority. A valid code address alone does not establish authority. Direct statically resolved calls may rely on compiler/linker proofs.
- Checked references preserve provenance, bounds, lifetime, generation, access rights and isolation domain independently of any hardware signature. Authentication alone is not a proof of these properties. Native raw access remains limited to existing approved trusted host profiles. No new pointer conversion or guest native admission.
- Ordinary validation failures (e.g. a correctly decoded revoked handle) follow their defined typed error path; corruption of trusted control-flow metadata or a platform integrity trap is not a catchable guest error. Contain only at a demonstrated isolation boundary; a shared corrupted process must not be resumed.
- No implicit suspension, ignored error obligation, or actor state access is introduced.

## Continuation and actor integrity

A continuation's abstract identity binds its owning execution domain, actor incarnation when applicable, task identity, continuation site, code generation and live ownership obligations. These are semantic fields, not a prescribed memory layout. Admission and consumption are linearized against cancellation, retirement and upgrade. A continuation may resume only at its legitimate site, at most once per suspension ticket, with a live lease and valid effect contract. A resuspension obtains a distinct ticket. Concurrent completion must settle once; code retirement waits for outstanding references or a separately proven migration. Generation exhaustion must not reuse a live identity.

Actor dispatch likewise checks actor identity, lifecycle and allowed message/handler contract; supervision uses the existing authenticated CONTROL path. A stale or retired reference cannot designate a replacement incarnation implicitly. Ordinary permission denial and stale external handles need not imply internal corruption.

## Platform mechanisms and target evidence

Microsoft CFG and hardware stack protection, Arm pointer authentication (PAC) and branch target identification (BTI), Intel CET, LLVM CFI, WebAssembly validation, and managed type safety are implementation options, not interchangeable security claims. Arm MTE is a separate memory-safety mitigation, not CFI. A native compiler may support several independent mechanisms depending on toolchain, architecture, OS, linker, loader and execution mode. Hardware presence alone does not establish enforcement.

Use existing target profiles to express required features; no CLI spelling or mandatory hardware policy is ratified here. Report each mechanism separately as required/optional, requested, built, active, and evidence status. If required but not established, fail the corresponding build/admission gate instead of silently downgrading. A software semantic check cannot be advertised as a hardware feature. Managed, browser and HDL targets must preserve applicable abstract semantics using their own enforcement, or explicitly reject unsupported operations. Native FFI and hot loading require separate admission and compatibility evidence; unknown foreign effects do not inherit trust.

## Proposed test obligations

All cases below are unexecuted design obligations; no syntax or diagnostics beyond existing contracts are introduced.

| ID | Obligation | Expected outcome |
| --- | --- | --- |
| INT-001 | Ordinary safe operation inside an admitted unsafe block | Same checked semantics as outside |
| INT-002 | Unsafe callable without lexical permission | Reject using existing context diagnostic |
| INT-003 | Unsafe operation without independent grant | Reject using existing grant diagnostic |
| INT-004 | Unsafe token in restricted TenantVM | Reject per existing profile |
| INT-005 | Legitimate indirect callable with compatible contract | Execute expected result |
| INT-006 | Incompatible callable contract or unresolved authority | Reject at applicable admission boundary |
| INT-007 | Valid typed reference with revoked lifetime | Defined rejection, no access |
| INT-008 | Legitimate actor dispatch | Exactly the authorized handler |
| INT-009 | Retired actor incarnation reference | Defined stale-reference rejection |
| INT-010 | Valid suspension and completion | Exactly one continuation resumption |
| INT-011 | Duplicate completion notification | No second resumption |
| INT-012 | Cancellation or retirement wins admission race | No subsequent unauthorized resumption |
| INT-013 | Code generation retirement with outstanding continuation | Keep required code live or reject retirement |
| INT-014 | Required target mitigation cannot be established | Build/admission fails closed |
| INT-015 | Optional mitigation unavailable | Accurate capability report, no false certification |
| INT-016 | Integrity failure in trusted metadata | Fail closed at actual fault boundary; no guest catch/recovery |
| INT-017 | Ordinary denied capability | Existing typed denial, not false fatal corruption |
| INT-018 | Optimization/inlining of checked operation | Semantic checks preserved or independently proven redundant |

Use benign typed fixtures and source-free abstract lifecycle models first. Any physical fault-containment test must use the disposable bounded child-process rules in chapter 28. Record exact compiler/source/tree/artifact identity, target/toolchain, actual executed steps, mechanism-specific activation evidence and outcome. A model check or binary inspection alone is not guest execution or proof of active hardware enforcement.

## Rollout

1. Reconcile this proposal with existing unsafe, pointer, callable, continuation and fault contracts before ratification.
2. Add a shared target registry, safe positive/negative typed fixtures and an abstract continuation lifecycle model.
3. Establish per-target evidence for existing typed dispatch first; then add supported native mitigation profiles and verify the resulting artifacts/runtime.
4. Extend checks to hot loading and FFI without weakening the unsafe/authority gates. Track each backend independently.

References for implementation research: [Microsoft Control Flow Guard](https://learn.microsoft.com/en-us/windows/win32/secbp/control-flow-guard), [Clang CFI](https://clang.llvm.org/docs/ControlFlowIntegrity.html), [Clang pointer authentication](https://clang.llvm.org/docs/PointerAuthentication.html), [WebAssembly core specification](https://webassembly.github.io/spec/core/).

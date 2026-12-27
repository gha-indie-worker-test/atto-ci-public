# AttoLang Core → Alloc → Std: version 1 contract

**Canonical names:** `atto.core`, `atto.alloc`, `atto.std`, and optional `atto.runtime.actor`. New guest modules and fixtures use `.atto`. Legacy `ores.*` imports, `.ores` files, repository names, existing compiler binaries, and ABI symbol names are compatibility surfaces, **not** the canonical public names.

This PR specifies a backend-neutral, executable **policy-model checker**, not a shipped runtime/compiler profile. The existing LLVM `tools/core-baremetal-gate` exercises an **older `ores.core`** module on Cortex-M QEMU; it does **not** establish that this canonical `atto.core` fixture links or runs. Every new backend evidence field therefore remains `NOT_EXECUTED`.

## `std.actor` source namespace versus optional actor runtime

The compiler-owned `.atto` standard actor library uses `use namespace std.actor;`.
The existing `atto.runtime.actor` name remains the optional runtime/profile
namespace. These names identify **different surfaces**: declaring/importing
a pure `std.actor` predicate never grants actor spawn, CONTROL, scheduler,
mailbox or supervisor authority. A source importer must resolve the
library explicitly, and an actor-capable build must separately admit the
runtime profile. `std.actor` belongs to the optional **actor** tier despite
its `std.` spelling; ordinary `std` must remain usable without actors.
Do not install an automatic alias between the two namespaces.

See [`STD_ACTOR_PARITY_V1.md`](STD_ACTOR_PARITY_V1.md) and
[`std-actor-parity-v1.json`](../contracts/std-actor-parity-v1.json).
The contract covers all **eleven** `atto-source.*` repositories; the
self-hosted and realtime repositories are bootstrap-only, so their `std.actor`
contract is `NOT_IMPLEMENTED`, never a fabricated guest PASS.

## Layer boundaries

| Tier | Allowed library dependencies | Capabilities | Representative APIs |
| --- | --- | --- | --- |
| `atto.core` | Core only | None | values, borrowing, fixed-capacity/caller-provided storage, slices, pure algorithms, Option/Result once supported |
| `atto.alloc` | Core, Alloc | Explicit allocator | growable strings, collections, owned regions, heap-backed buffers |
| `atto.std` | Core, Alloc, Std | Allocator + platform capabilities per API | async filesystem/networking, clocks, environment, process services |
| `atto.runtime.actor` | Optional runtime, never implicit | Bounded static scheduler/mailbox **or** hosted executor/mailbox/supervision | actor admission, delivery and lifecycle |

A `core+static-actor` profile uses **caller-owned, fixed-capacity** storage and may not acquire an allocator, OS or hosted executor. `std` without actors must remain possible. The compiler must distinguish allocation from an already-provided arena; an arena that only borrows caller-provided storage belongs in Core, while establishing/growing owned storage needs an explicit allocator capability. An allocation-free Future/polling representation may live in Core, but task spawning/timers/scheduling require capabilities; Future layout is **not yet certified**.

## Required compiler and artifact gates

1. Admit canonical names as compiler-owned modules and keep old spellings as identity-preserving compatibility aliases. No filesystem shadowing, traversal, duplicate unit identities or caller-supplied source substitution.
2. Check imports **transitively**, including compiler-generated code and negative/error paths: Core may not import Alloc, Std or actors; Alloc may not import Std or actors; Std may not implicitly import actors. Application profiles explicitly enable the optional actor runtime.
3. Make the profile selector fail closed for unsupported targets and capabilities. The JSON presets describe desired combinations, **not** existing CLI flags.
4. LLVM milestone: compile the checked-in `core-numeric.atto` through the real frontend to ARM IR/object; audit undefined support ABI symbols and ELF sections/segments; link without libc, allocator, GC, OS, constructors or actor startup; boot QEMU and assert source-produced results. Add negative probes for forbidden direct/transitive imports, generated helpers, and deliberate hosted symbol injection.
5. Prove canonical `.atto` blob identity independently across all compiler repositories, with explicit status for Atto self-hosted, Cranelift, Forge, HDL, Java/GraalVM, JS, LLVM, .NET, realtime, Rust/Wasm, and standalone Wasm before reporting parity. A source-only contract check, missing compiler, zero-step CI, or compiler-rejection-only test never counts as executable guest evidence.

Use `node --test tests/atto-library-profiles-v1.test.mjs` to run the **policy-model tests**. Other backends may implement the checker and attach independently observed exact-head execution receipts, but must not replace `NOT_EXECUTED` in this specification with claims derived from the policy-model test.

## Integration ownership

- LLVM [#1390](https://github.com/ores-truffle-oreslang/oreslang-source.llvm/pull/1390) already proposes `atto.core` import aliases; integrate there, not as a conflicting duplicate patch.
- LLVM [#1425](https://github.com/ores-truffle-oreslang/oreslang-source.llvm/pull/1425) and [#1427](https://github.com/ores-truffle-oreslang/oreslang-source.llvm/pull/1427) own separate canonical numeric/hosted source work.
- The legacy bare-metal gate must be *extended* to consume the canonical AttoLang fixture after these dependencies settle, retaining its existing no-libc audit and negative-mutation checks.

## Exact-head GitHub run classification

`lib/atto-library-run-evidence-v1.mjs` classifies fetched GitHub run and job
objects. Null/empty steps imply `RUNNER_ADMISSION_FAILURE`, not failed guest
tests or a successful compile. Duplicate job names/step identities, mismatched
PR heads and missing runner identity fail closed. Even all-green steps yield
`EXECUTED_STEPS_UNVERIFIED`: a reviewer must independently verify exact Git
tree read-back, run attempt, output artifacts, compiler invocation, actual
guest execution and negative mutation before recording compiler-backed proof.
The source-contract workflow runs both Node suites but **never** promotes backend
evidence itself.

## Hardening: exact ARM freestanding ABI allowlist

LLVM's `tools/core-baremetal-gate/src/audit.rs` has a closed 27-symbol
`SUPPORT_ABI` (memory helpers, exact ARM RTABI helper names, and
`__mulodi4`). The original blanket `__aeabi_` prefix in this v1
conformance manifest was broader than LLVM's implementation and could
misclassify unknown generated helpers as allowed. The v1 source contract
now pins the **complete exact list** and sets
`permittedExternalHelperPrefix: null`. Mutation tests prove adding an
unknown `__aeabi_` name or restoring a prefix fails policy validation.

This aligns with LLVM #1481's *actual* compiler-output IR/object/linker
negative helper-injection gate. It is still a source/policy model until
native compilation and QEMU execute on the exact PR head.

## Cross-run, cross-attempt and step-state evidence hardening

The GitHub job snapshot must now match its enclosing run's exact numeric
`run_id`, positive `run_attempt` and `head_sha`. When a workflow path is
supplied, it must be the expected source-owned `.github/workflows/*.yml`.
Step numbers must be monotonically 1-based in reported order and a completed
job cannot contain queued, null-conclusion, or unknown-outcome steps. Tests
mutate each field independently to prove that green metadata from another
run or attempt never upgrades execution evidence.

On 2026-11-07 UTC, a retry of conformance source-only GitHub run
`42316175135` was accepted as attempt 2 but again failed at runner
admission (no steps or allocated runner). This is a **runner service or
administration investigation**, not a compiler failure. Organization Actions,
billing and runner-management settings are not accessible via the available
GitHub connector; an administrator must inspect those settings. This
classifier never converts step metadata alone into verified guest parity.

## Real source-owned runner admission negative fixture (November 7 UTC)

`evidence/atto-library-source-only-runner-admission-20261107.json` records
GitHub run `42316175135` on exact prior PR head
`c7ce8820096d273c5edd13d2e0b89e8d6a09f22e`. Initial job
`128229200850` (attempt 1) and retried job `128244790877` (attempt 2)
were both reported failed, `runner_id=0`, and `steps=[]` in the GitHub
attempt-scoped job API. The source-only Node regression checks both real
snapshots and deliberately substitutes a forged stepful job across attempts;
both remain non-promoting. This is public run metadata, **not** source export,
actual compiler testing or proof that a particular billing setting caused
the admission failure. The administrator incident remains [#315](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/issues/315).

## Fail-closed unfinished and contradictory zero-step classifications

New negative tests distinguish an in-progress job with not-yet-populated
steps from a **completed, failed, unallocated** runner-admission failure.
A zero-step job marked successful, or a completed zero-step job with a
positive runner ID, is now classified `UNTRUSTED_EVIDENCE` rather than
incorrectly claiming runner-admission failure. Required compiler steps
marked skipped remain `NO_REQUIRED_EXECUTION`. These are policy-model
regressions, not compiler guest receipts.

## Count only actually completed command steps

The evidence classifier's `executedSteps` counter no longer counts
`conclusion=skipped` or `neutral` as observed executed commands.
A completed, failed, zero-step job is classified as runner admission failure
**only** when its runner identity is explicitly `runner_id=0`; missing,
unknown or positive runner IDs instead fail closed as `UNTRUSTED_EVIDENCE`.
Four independent regression groups check skipped, neutral, missing/invalid
runner identities and the observed GitHub zero-step incident. These tests
are source-only checks and do not establish real compiler guest execution.

## GitHub workflow YAML failure is distinct from job runner admission

Two actual source-owned workflow runs had **no jobs created**:
.NET `42331491997` at head `eee2710e...` and Forge
`42331638359` at head `829a0294...`. Both corresponded to
malformed, duplicated YAML introduced by literal-unsafe source editing.
After reconstruction from pinned intact Git blobs, .NET run
`42332192855` and Forge run `42332274617` created their expected
jobs, but those jobs still failed with `runner_id=0`, `steps=[]`.
The conformance classifier now reports `WORKFLOW_JOB_CREATION_FAILURE`
for a completed failed run with no jobs and reserves
`RUNNER_ADMISSION_FAILURE` for completed failed, zero-step jobs with
explicit zero runner identity. The frozen real API snapshots and four
mutation/regression tests are source-only evidence. None represents
native/guest execution.

## Cancelled/skipped jobs are not runner-allocation failures

A completed GitHub run with no job steps must not automatically be called
a runner-admission failure. The classifier now requires **both** the run
and target job to conclude `failure`, plus explicit `runner_id=0`.
Cancellation and skips are `NOT_EXECUTED`; success/unknown/inconsistent
outcomes are `UNTRUSTED_EVIDENCE`. New adversarial tests cover cancelled
runs, skipped jobs, timed-out results, null job conclusions and contradictory
run/job status combinations. This preserves the independent
`WORKFLOW_JOB_CREATION_FAILURE` class for zero-job runs and continues to
withhold compiler-parity status from all source-only tests.

## Fail-closed runner identity before step execution classification

The source-only classifier must never label a job with
`runner_id=0` and purported completed steps as `EXECUTION_FAILED`.
It now validates a positive allocated runner **before** using the
step-level outcomes to classify actual execution. Any contradictory
stepful zero-runner snapshot is `UNTRUSTED_EVIDENCE`, with
`executedSteps=0`. New negative cases cover forged success, forged
failure, and an allocated failing control. Real GitHub Actions
`steps=[]` remain runner-admission failures only under the explicit
completed/failed/unallocated conditions. This does not prove exact
guest source execution or artifact provenance.

## Deterministic adversarial execution-evidence matrix

An additional zero-dependency Node test performs **560** deterministic
metadata mutations against otherwise stepful, head/attempt-bound job
records. None may reach the `EXECUTED_STEPS_UNVERIFIED` state.
It explicitly tests cross-run and cross-attempt substitution,
zero/null runner IDs, skipped/neutral steps, incomplete step states,
reordered or missing required steps and invalid numbering. The
control also demonstrates that a fully green stepful job remains
`EXECUTED_STEPS_UNVERIFIED`, never certified parity, until an independent
receipt, compiler and source tree audit. A separate zero-step table
covers cancelled, skipped, failed and contradictory outcomes.
This suite is source-only security-policy validation.
## Eleven-compiler implementation matrix (2026-11-21)

The manifest reserves one **NOT_EXECUTED** exact-guest-evidence slot for every current `atto-source.*` compiler: `atto`, `cranelift`, `forge`, `hdl`, `java`, `js`, `llvm`, `net`, `realtime`, `rs`, and `wasm`. These slots are not claims about each backend's general maturity; repositories that are only scaffolds are still explicitly unverified for this shared portable library profile.

Relevant implementation work already in progress, not duplicate proposals:

- LLVM: [#609](https://github.com/atto-lang/atto-source.llvm/pull/609) (canonical core/alloc) → [#629](https://github.com/atto-lang/atto-source.llvm/pull/629) (alloc registry and fail-closed std), plus [#16](https://github.com/atto-lang/atto-source.llvm/pull/16) for a separate bounded freestanding guest.
- Java: [#1416](https://github.com/atto-lang/atto-source.java/pull/1416) (Core/Std guest import admission; existing merge conflict must be reconciled).
- Forge: [#162](https://github.com/atto-lang/atto-source.forge/pull/162) (compiler frontend/guest scalar and closed import boundary).
- JS: [#78](https://github.com/atto-lang/atto-source.js/pull/78) (pure integer `core` static linker; new canonical `atto.core/numeric` and `.atto` suffix aliases remain a narrow subset).
- Wasm: [#185](https://github.com/atto-lang/atto-runtime.wasm/pull/185) (explicit core-only LLVM bridge); this cannot independently prove native compiler or guest evidence.
- Rust: [#465](https://github.com/atto-lang/atto-source.rs/pull/465) (fail-closed compiler-owned Atto library imports and local shadow denial) plus [#417](https://github.com/atto-lang/atto-source.rs/pull/417) (std.buffer exact-byte admission candidate, not linked guest support).
- HDL: [#50](https://github.com/atto-lang/atto-source.hdl/pull/50) (explicit compiler-side library-profile rejection in fixed-width RTL subset, not full `core`/allocator/std support).
- Cranelift: [#82](https://github.com/atto-lang/atto-source.cranelift/pull/82) adds deliberate pre-IR/native-JIT denial for unlinked libraries; this is not compiler-owned Core linking. .NET, self-hosted and realtime: named evidence slots remain `NOT_EXECUTED` until a profile-capable frontend and actual guest tests are integrated.

The policy model now adds negative fixture candidates for `alloc -> std` and `std -> actor`, in addition to the existing `core -> alloc/std` checks. No unsupported import should silently fall back to a local guest file or host module. For each backend, a passing claim requires its own **actual** current-head compiler, profile selection, real guest execution, forbidden-import negative before IR/no artifact, and independently verifiable toolchain/run/artifact provenance. Host-only structural tests stay `NOT_EXECUTED` here.

### Local test checkpoint

The checked-in manifest and policy checker were fetched from this branch and exercised in-process using V8: **19/19** positive/negative cases passed (including eleven forged-PASS denials). This **is not** source-owned Node CI. Conformance workflow run [#44947412464](https://github.com/atto-lang/atto-platform-conformance/actions/runs/44947412464) failed before any steps were exposed (`steps=null`); classify as `NOT_EXECUTED` / runner-admission failure rather than code-test failure.

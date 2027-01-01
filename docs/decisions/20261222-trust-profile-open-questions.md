# Decision log: .NET trust-profile open questions (2026-12-22)

## Status
**Tracking surface, not yet resolved.** Single home for the open questions raised by the trust-profile proposal (#1251) and its companions (#1252 `tenant-multi-actor.md`, #1253 `dotnet-host-ffi.md`), so they survive across PRs. Open entries cross-reference the PR or issue that owns them; a resolved entry moves to **Resolved** with its date, decision and rationale. This matches the decision-doc house style of `docs/WASMTIME_TENANTVM_DECISION_20261118.md` (#188).

## Open questions
| ID | Question | Owner / where forced | State |
| --- | --- | --- | --- |
| DQ-1 | `NativeVmIsolate` migration: revive it as a first-class trusted-isolated runtime route, or fold trusted-isolated into `TrustedInProcess` behind a policy flag (isolated heaps + borrowing policy as actor configuration, not a new `IsolationMode`)? | #188 — forced by the reconciliation comment posted 2026-12-22 (cross-references #1251/#1252/#1253, #1249) | OPEN. Recommendation: fold behind a policy flag; the trusted-isolated profile has no distinct runtime machinery, so a policy flag over the one live CIL path is cheaper to qualify. If folded, record `NativeVmIsolate` as superseded-by-flag in #1251's mapping table and `docs/VM_ISOLATE_CONTRACT.md`. |
| DQ-2 | Borrow-checker design: shared vs separate borrow checking between trusted shared and trusted isolated profiles? | Subsumed by DQ-1 — the policy-flag answer determines whether borrowing is one checked policy or two | OPEN, folded into DQ-1. Do not design in isolation. |
| DQ-3 | Windows x64 CET shadow-stack conflict (wasmtime-dotnet #374): upstream fix or reviewed mitigation? | Upstream; carried as a platform blocker in #188 and all three proposals | BLOCKED. Probe exits 78 on all Windows until resolved. Never disable CET as the workaround. |

## Resolved
- None yet.

## Related surfaces
- #1251 `docs/proposals/trust-profiles.md` — umbrella proposal; IsolationMode mapping section.
- #1252 `docs/proposals/tenant-multi-actor.md`, #1253 `docs/proposals/dotnet-host-ffi.md` — companion proposals (no open questions of their own; they carry adopted #188 gates).
- #188 `feat/wasmtime-tenantvm-policy-20261118` — `IsolationMode`, `docs/WASMTIME_TENANTVM_DECISION_20261118.md`, `docs/VM_ISOLATE_CONTRACT.md`.
- #1249 — conformance target (root + tenant-vm, AOT-only, actor heaps, thread topology).
- `docs/decisions/20261223-p0-2-qualification-gap-map.md` — gate-by-gate inventory of #188's qualification scaffolding (P0-2); DQ-1's live evidence is gate 12 there.
- `docs/decisions/20261224-artifact-provenance-mechanism.md` — decided provenance mechanism (P0-2 step 3); independent of DQ-1/DQ-2/DQ-3, applies to both the trusted-CIL and WASM routes.
- `docs/decisions/20261224-trust-profile-configuration-surface.md` — draft config surface (P0-3 first item); invariants decided under both DQ-1 branches, exactly one profile→route table row deferred to DQ-1.
- `docs/decisions/20261224-isolated-boundaries.md` — decided isolated-boundary semantics record (P0-3 third item); second independent argument for DQ-1's recommendation (the trusted-isolated boundary is already route-agnostic in live code).
- `docs/decisions/20261224-wasmtime-wiring-surface.md` — decided wiring-surface contract (P0-3 next item); independent of DQ-1 (the `WasmtimeSandbox` row never depended on the trusted-isolated answer); gives the "production `OresVmHost` integration" gap-map row an acceptance target.
- `docs/decisions/20261224-scheduler-integration-surface.md` — decided scheduler-integration record (P0-3); independent of DQ-1; codes the #1251 "one root runtime, no scheduler per TenantVM" invariant against live `ActorScheduler`/`ActorDispatchDomains`/pump machinery and sets the lifecycle sweep's acceptance target.
- `docs/decisions/20261224-cancellation-backpressure-quotas.md` — decided pressure-surface record (P0-3); independent of DQ-1 and of the Wasmtime wiring; pairs the cancellation/queue-bound/hard-fuel valves into one contract (admission-time quota binding, the retire-on-stop rule, refusal-never-silent-drop) and sets the sweep's saturation/cancellation acceptance target.
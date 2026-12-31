# Phase 0 — Pinned baseline + conformance matrix (all 13 atto-source.*)

Pinned 2026-12-21 (GitHub API, default branch `main`). Local clones in
/private/var/folders/py/p02bb3nd7n7_n9bplqrp27vh0000gp/T/opencode/atto-audit
are depth-1 at these heads (conformance dc8b73e, java 215098a, llvm 1934972,
etc.). Do not use ~/codes/atto-lang clones — stale Dec 11-16.

Published 2026-12-23 from the Phase 0 audit handoff
(`~/.opencode/plan/phase0-matrix.md`). The pinned SHAs below are the audit
baseline; `atto-platform-conformance` main had advanced to `9d524e6577bc`
by publication time. No README may claim more than its matrix row.

| Repo | SHA (main) | Visibility | Pushed |
|---|---|---|---|
| atto-spec | 813ec9033812 | public | 2026-12-21T17:04:05Z |
| atto-platform-conformance | dc8b73ea4c74 | public | 2026-12-21T17:08:34Z |
| atto-source.java | 215098a50790 | public | 2026-12-21T17:02:06Z |
| atto-source.rs | ab476295e7ce | public | 2026-12-21T17:06:02Z |
| atto-source.llvm | 193497221fa3 | public | 2026-12-21T17:09:41Z |
| atto-source.js | 92686db88d45 | public | 2026-12-21T17:05:20Z |
| atto-source.forge | 9117f9665990 | public | 2026-12-21T17:02:43Z |
| atto-source.net | acfeb99eb993 | public | 2026-12-21T17:07:25Z |
| atto-source.cranelift | 8e7acc440479 | public | 2026-12-21T17:02:46Z |
| atto-source.atto | fea511a5217d | public | 2026-12-21T17:15:44Z |
| atto-source.hdl | 50bb542d6956 | public | 2026-12-21T17:03:26Z |
| atto-source.realtime | 9790e4421c3b | public | 2026-12-21T17:13:10Z |
| atto-source.rust | 78152362b152 | private | 2026-12-21T17:21:00Z |
| atto-source.wasmtime | acfeb88a4681 | private | 2026-12-21T17:20:21Z |
| atto-source.mini | 158b796382a3 | private | 2026-12-21T17:20:47Z |

## Matrix (PROVEN / PARTIAL / ABSENT / EXEMPT — evidence from fresh-main audits)

| Repo | OresVM | Scheduler | Guest zero-GC | Process zero-GC | Sealed AOT | JIT profile | Tenant isolation |
|---|---|---|---|---|---|---|---|
| java | PARTIAL — OresVM.java owns root+control OresScheduler; ActorRuntime standalone bypass (ActorRuntime.java:1277-1333) | PARTIAL — OresScheduler facade over LocalityCarrierPool; physical turns serialised | ABSENT — strict modes throw (ActorHeapAdmission.java:67-83); NativeBuildMode hard-coded false | ABSENT | ABSENT — UseFallbackRuntime=true in native-aot profile | PRESENT (Graal/Truffle) | PARTIAL — trusted substrate only |
| llvm | PARTIAL — OresVM.hpp (889 lines) + NativeOresVM.c; scheduler planned | PARTIAL — OresIsolateVM not production scheduler | PARTIAL — no tracing GC on guest paths; not certified | ABSENT | PARTIAL — tenant-VM guest AOT only | ABSENT (native) | PARTIAL — validated cage proof required |
| net | PARTIAL — OresVmHost.cs; NativeVmIsolate fail-closed (OresVmHost.cs:217) | PARTIAL — Thread lanes / ActorDispatchDomains, not OresScheduler | PARTIAL — ActorArena NativeMemory; CLR GC remains | ABSENT | ABSENT — NativeAOT host != guest AOT | PRESENT (CIL) | ABSENT — not AppDomain/heap/process isolation |
| cranelift | ABSENT — isolate.rs:235 OresVM is Mutex<HashMap> admission only | ABSENT | ABSENT — claim ahead of stage-0 JIT | ABSENT | ABSENT — README: no full AOT | PRESENT (JIT by design) | ABSENT — trusted scalar only |
| forge | ABSENT — isolate.hpp:16 host accounting only, "NOT sandboxed" | PARTIAL — ActorCooperativeScheduler, max_parallelism=1 | ABSENT — stage-0 only | ABSENT | ABSENT — jit/tiered.cpp:10-23 interpreter-only | PRESENT (interpreter) | ABSENT — trusted only |
| wasmtime | ABSENT — no OresVM class; docs only | ABSENT | PARTIAL — strict-AOT admission rejects GC types | ABSENT | PARTIAL — precompile serialize() exists; no host enforces precompiled-only | PRESENT (runtime Cranelift) | PARTIAL — Store/Instance, proof outstanding |
| js | ABSENT | PARTIAL — single dispatchOne() lane, Worker control loop | ABSENT — V8 GC; own docs admit not zero-GC ABI | ABSENT | ABSENT — ESM/JIT/GC | PRESENT (V8) | ABSENT — Workers rejected for untrusted (tenant-isolation-policy.mjs:36-42) |
| rs | ABSENT — host Mailman/OresScheduler in browser only | ABSENT (guest frames only) | PARTIAL — 1 MiB bump heap, never freed, panic code 3 | ABSENT | PARTIAL — Wasm guest, no native AOT | ABSENT | PARTIAL — Wasm memory cage |
| rust | ABSENT — "granddad" = root guest context (README:19,46) | PARTIAL — NIO reactor + worker pools, own services | ABSENT — NOT_CERTIFIED, stage-0 scalar ELF | ABSENT | PARTIAL — stated no-fallback, stage-0 only | PRESENT (rapid tier) | PARTIAL — actor isolation, unproven |
| mini | EXEMPT — actor-free by design | EXEMPT — no scheduler | ABSENT — "No zero-GC implementation certified" | ABSENT | PARTIAL — build-time Cranelift objects, scalar-only | ABSENT | EXEMPT |
| atto | EXEMPT — stage-0 scalar, NOT SELF-HOSTED | EXEMPT | ABSENT | ABSENT | ABSENT | ABSENT | EXEMPT |
| realtime | EXEMPT — bootstrap only, NOT_IMPLEMENTED | EXEMPT | ABSENT | ABSENT | ABSENT | ABSENT | EXEMPT |
| hdl | EXEMPT — TENANT_VM_RUNTIME_SUPPORT=UNSUPPORTED, fail-closed | EXEMPT | ABSENT | ABSENT | ABSENT | ABSENT | EXEMPT |

## Test org (verified live, 2026-12-21)

- PRIMARY: usa-acc/atto-xo-ci-mirror — run 50744119726, success, 5 steps
  (checkout/probe/post), pushed 2026-12-21T06:35:12Z. Permissions: admin/push.
- BACKUP: sonus-auris/atto-xp-ci-probe — run 50739086581, success, 5 steps.
- AVOID: ORESoftware-test/atto-ci (3-5s failures), scintilla-run/atto-ci (3-4s),
  atto-lang private repos (0-step failures, e.g. rust run 50705789563).

## Mirror-CI (updated 2026-12-23)

- NEW PRIMARY: `bretelle-co/atto-mirror-ci` (private, dedicated mirror repo,
  generic `mirror/*` workflow). Probe run **51441220337** — success, 7 steps
  (checkout/probe/build-if-present/receipt), `ubuntu-latest`, branch
  `mirror/probe-1`. https://github.com/bretelle-co/atto-mirror-ci/actions/runs/51441220337
- FALLBACK: `usa-acc/atto-xo-ci-mirror` (run 50744119726, success, 5 steps).
  Backup: `sonus-auris/atto-xp-ci-probe` (run 50739086581, 5 steps).
- Do NOT use `bretelle-co/atto-ci` (3–4s failures).

## Mirror-CI procedure

1. Mirror exact Git tree (by tree SHA, not branch name) into a TEMPORARY
   branch in `bretelle-co/atto-mirror-ci` via git push. Inject
   `.github/workflows/mirror.yml` from `main` into the mirrored tree so
   the push triggers the workflow. No GITHUB_TOKEN cross-org checkout,
   no secrets.
2. Run the source repo's own workflows against the local mirror.
   Require steps > 0, real guest execution, negative tests reject
   before output, GC/JIT instrumentation present.
3. Record run IDs + guest receipts. Delete the temp branch.
   Mirror pass = evidence only; nothing promotes to atto-lang until
   receipts are authenticated.

## Next execution steps

1. Phase 0: relabel READMEs to match; fix "granddad" terminology in
   atto-source.rust.
2. Phase 1: OresVM contract in atto-spec; harden java -> llvm -> net ->
   wasmtime -> cranelift/forge -> js/rs/rust (per-repo OresVM, no shared
   C library). Mirror-test each PR in bretelle-co/atto-mirror-ci.
3. Phase 2: guest zero-GC, then process zero-GC. Phase 3: sealed-AOT
   reject-before-output, JIT profiles labelled. Phase 4: spec-18 actor
   semantics (restart, bounded mailboxes, stack containment).
4. Phase 5: Java/LLVM/.NET conformance adapters. Phase 6: shared-C
   decision gate (deferred).

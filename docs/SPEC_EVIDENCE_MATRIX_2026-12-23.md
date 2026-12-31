# Spec claims vs. executed evidence — 2026-12-23

Snapshot: `v1.0.0-2026-12-23` at `7d9dbb6f76db6c27b1c52a3dde665fd20f11fd24`
(`origin/main` of `atto-lang/atto-spec`). Everything merged after this tag is
1.1 proposal work until ratified. This matrix audits the snapshot only; it
does not promote any claim.

## Classification

- **normative + guest-tested** — a conformance obligation for the claim has
  executed guest evidence on at least two backends (the bar used by
  `conformance/negative/manifest.json`).
- **normative + host-only** — the claim is normative in the snapshot, but its
  only evidence is host-side (validator, oracle, or compile-only checks).
- **proposal** — not normative in the snapshot; a draft, RFC, or open
  question awaiting a dated decision.

## Chapter matrix (numbered chapters 00–29)

Every chapter has a `conformance/chapter-*-v1.json` obligation file. All 52
chapter obligation files are `NOT_EXECUTED` at the snapshot (verified by
`grep '"status"' conformance/chapter-*.json`): no chapter-level guest
evidence exists yet. The only guest-tested evidence in the snapshot is the
15-case negative suite (below), which covers rejection rules, not chapter
semantics. Chapters are therefore **normative + host-only** at most, and
chapters whose text is explicitly a proposal/RFC are **proposal**.

| Chapter | Spec file | Obligation file | Classification |
|---|---|---|---|
| 00 | `spec/00-scope-and-status.md` | `conformance/chapter-00-scope-and-status-v1.json` | normative + host-only |
| 01 | `spec/01-source-and-syntax.md` | `conformance/chapter-01-source-and-syntax-v1.json` | normative + host-only |
| 02 | `spec/02-types-and-patterns.md` | `conformance/chapter-02-types-and-patterns-v1.json` | normative + host-only |
| 03 | `spec/03-functions-and-effects.md` | `conformance/chapter-03-functions-and-effects-v1.json` | normative + host-only |
| 04 | `spec/04-ownership-and-memory.md` | `conformance/chapter-04-ownership-and-memory-v1.json` | normative + host-only |
| 05 | `spec/05-actors-and-state.md` | `conformance/chapter-05-actors-and-state-v1.json` | normative + host-only |
| 06 | `spec/06-async-and-scheduling.md` | `conformance/chapter-06-async-and-scheduling-v1.json` | normative + host-only |
| 07 | `spec/07-errors-and-failure.md` | `conformance/chapter-07-errors-and-failure-v1.json` | normative + host-only |
| 08 | `spec/08-isolation-and-permissions.md` | `conformance/chapter-08-isolation-and-permissions-v1.json` | normative + host-only |
| 09 | `spec/09-modules-and-aot.md` | `conformance/chapter-09-modules-and-aot-v1.json` | normative + host-only |
| 10 | `spec/10-dop-and-realtime.md` | `conformance/chapter-10-dop-and-realtime-v1.json` | normative + host-only |
| 11 | `spec/11-conformance.md` | `conformance/chapter-11-conformance-v1.json` | normative + host-only |
| 12 | `spec/12-open-questions.md` | `conformance/chapter-12-open-questions-v1.json` | proposal |
| 13 | `spec/13-supervisor-hierarchies.md` | `conformance/chapter-13-supervisor-hierarchies-v1.json` | normative + host-only |
| 14 | `spec/14-actor-pipeline-factories.md` | `conformance/chapter-14-actor-pipeline-factories-v1.json` | normative + host-only |
| 15 | `spec/15-nested-actor-pipelines.md` | `conformance/chapter-15-nested-actor-pipelines-v1.json` | normative + host-only |
| 16 | `spec/16-lexical-and-grammar-reference.md` | `conformance/chapter-16-lexical-and-grammar-reference-v1.json` | normative + host-only |
| 17 | `spec/17-primitives-and-core-types.md` | `conformance/chapter-17-primitives-and-core-types-v1.json` | normative + host-only |
| 18 | `spec/18-runtime-guarantees.md` | `conformance/chapter-18-runtime-guarantees-v1.json` | normative + host-only |
| 19 | `spec/19-observed-status-2026-11-03.md` | `conformance/chapter-19-observed-status-2026-11-03-v1.json` | proposal |
| 20 | `spec/20-virtual-actors-directory-inspection.md` | `conformance/chapter-20-virtual-actors-directory-inspection-v1.json` | normative + host-only |
| 21 | `spec/21-semantic-floor-and-parity.md` | `conformance/chapter-21-semantic-floor-and-parity-v1.json` | normative + host-only |
| 22 | `spec/22-canonical-removed-operators.md` | `conformance/chapter-22-canonical-removed-operators-v1.json` | normative + host-only |
| 23 | `spec/23-browser-compiler-profile.md` | `conformance/chapter-23-browser-compiler-profile-v1.json` | normative + host-only |
| 24 | `spec/24-aot-zero-gc-controlled-dynamism.md` | `conformance/chapter-24-aot-zero-gc-controlled-dynamism-v1.json` | normative + host-only |
| 25 | `spec/25-receive-invocation-stacks.md` | `conformance/chapter-25-receive-invocation-stacks-v1.json` | normative + host-only |
| 26 | `spec/26-bytes-and-async-tcp.md` | `conformance/chapter-26-bytes-and-async-tcp-v1.json` | normative + host-only |
| 27 | `spec/27-actor-heaps-stacks-and-hot-upgrade.md` | `conformance/chapter-27-actor-heaps-stacks-and-hot-upgrade-v1.json` | normative + host-only |
| 28 | `spec/28-explicit-initialization-no-implicit-defaults.md` | `conformance/chapter-28-explicit-initialization-no-implicit-defaults-v1.json` | normative + host-only |
| 29 | `spec/29-guard.md` | `conformance/chapter-29-guard-v1.json` | normative + host-only |

Unnumbered files under `spec/` (64 files total, including duplicate-numbered
variants such as `spec/22-concurrency-and-shared-ownership.md` and
`spec/23-effects-and-lifetimes.md`) are **proposal** unless a dated decision
in `decisions/` ratifies them; they have no chapter obligation file of their
own. Theater, event-sourced-actor, and hot-upgrade material is proposal
until its conformance obligation is executed.

## Cross-cutting evidence at the snapshot

- **Negative conformance suite** (`conformance/negative/`): 15 cases,
  5 `PASS` (rule-level rejection on ≥2 backends: `blocking-helper`,
  `actor-direct-state-access`, `aot-runtime-eval`, `aot-jit-fallback`,
  `guard-else`), 10 `NOT_EXECUTED`. Guest-execution evidence
  (`conformance/negative/guest-results.json`): LLVM traps recorded for
  `overflow(1)`, `div_zero(0)`, `bad_shift(64)`; `arith-int-min-div-neg-one`
  is compile-time `REJECTED-RULE` on LLVM; all 3 Java guest attempts are
  `BLOCKED_ENVIRONMENT` (GraalVM/polyglot `libgraal` mismatch), not guest
  rejections. No case is promoted on single-backend guest evidence.
- **Backend grammar claims** (`conformance/backend-grammar-conformance.json`):
  11 backends, all `NOT_VERIFIED`. Parser generation is deferred by
  `decisions/2026-12-22-grammar-parser-generation-deferred.md`; the interim
  gate is `tools/check-grammar.mjs` well-formedness plus backend-claim
  integrity.
- **Dated decisions** (`decisions/`): arithmetic, suspension, actor-hop
  fences, drop/cleanup ordering, AOT zero-GC invariant, and the
  grammar-parser-generation deferral — all 2026-12-22.
- **Single grammar artifact**: `grammar/grammar.ebnf` (96 productions,
  `tools/check-grammar.mjs` PASS at the snapshot).

## Non-claims

No chapter is guest-tested at the snapshot. No backend is verified against
the full grammar. The 5 `PASS` negative cases prove rejection of those
specific programs on those specific backends, not general conformance.

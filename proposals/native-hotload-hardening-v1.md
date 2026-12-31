# Native hotload hardening v1 (proposed)

Status: proposal (roadmap item 44). Hardens the native hot-load path:
authenticated artifact manifests, verified-byte binding and sealed
executable artifacts, so a running runtime can admit replaced code without
trusting anything but authenticated metadata and the exact immutable bytes it verified itself.

Scope: actor implementations only, including supervisors only when they are actors. Chapter 27 and the package linkage profile remain authoritative. Ordinary dynamic binding does not grant live replacement authority. Actor-private helpers may accompany an actor generation; shared live dependencies remain pinned. This proposal is not a backend implementation or qualification.

Companion evidence:

- `language/package-linkage-profiles-v1.md` — package artifact and identity:
  authenticated metadata and exact immutable bytes verified BEFORE loader
  init; package-dynamic modules resolved at load time.
- Merged PR #744 — actor-only hot loading independent of static/dynamic linkage.
- `atto-platform-conformance` #1976 — actor-only hot-upgrade vs
  dynamic-linkage qualification contract.
- `atto-guest-hotload-serving-exact-head.yml` CI (7 repos) — exact-head
  hotload serving gate.
- `docs/hot-upgrade-v1.md` (atto-deploy-stack.rs) — single-node upgrade
  modes; this document hardens the artifact layer underneath them.

## 1. The hotload trust chain

A hot-loaded unit of code is admitted only through this chain, in order:

1. **Authenticated manifest.** The artifact ships with a manifest signed by
   the release principal recorded in the topology manifest. The signature is
   verified before executable admission, loader initialization or guest execution. Reading bytes for verification is not execution.
2. **Exact immutable bytes.** Every code segment, data segment and relocation
   table is digest-bound in the manifest. The loader verifies digests of the
   *bytes it will map*, not bytes it was promised, and retains the verified
   immutable artifact handle through mapping. Reopening a mutable pathname is
   not equivalent. Bind the approved dependency closure to the same admission;
   a detected mismatch fails before execution.
3. **Sealed executable artifact.** In sealed profiles the artifact is closed
   world: no unresolved imports, no reflection surface, no runtime patching
   of code bytes. Sealed admission forbids a JIT fallback even when the
   linkage profile would allow one (linkage profiles v1).
4. **Loader-init ordering.** All of the above complete before the first
   instruction of the new artifact executes and before any mailbox delivery
   to actors of the new generation.

## 2. Generation binding

Each admitted actor candidate receives a **candidate identity** distinct from the
published actor route revision and physical-operation ticket. The following are
proposed refinements of Chapter 27, not a change to its committed revision rule:

- Candidate identities monotonic per supervisor tree; never reused, even after abort or retirement
  (borrow-checker #117 resource generation identity).
- Each physical invocation or operation has a distinct checked ticket bound to
  actor identity, incarnation and code generation. Matching a code generation
  alone cannot authorize releasing a later operation in that same generation.
  Cancellation is not physical completion. Exhaustion fails closed without wrapping.
- The actor incarnation and published code generation are bound into reservations,
  FFI handles and capability grants that outlive the admission (stable native ABI v1, Section 5: stale-generation rejection).
- Reported in runtime receipts alongside the build identity (roadmap item 5):
  a hotload claim from a stale head is not evidence.

## 3. Authenticated manifests — field rules

Minimum manifest fields (extensible, additive):

| Field | Rule |
| --- | --- |
| `artifactDigest` | sha256 over exact mapped bytes |
| `abiEpoch` | deploy-stack envelope epoch; admission checks envelope intersection |
| `stateSchema` | durable schema version; validate migrator admission before freeze, prepare migration after physical drain and before publication |
| `linkageProfile` | static/dynamic/hybrid; must match the target's verified implementation |
| `profile` | development/release/sealed/real-time; sealed implies static + closed world |
| `signer` | release principal id, resolvable in the topology manifest |
| `previousGeneration` | for replacement loads; enables rollback chains |

A manifest missing a required field, or signed by an unresolvable principal,
is rejected at admission with a diagnostic — never warned and admitted.

## 4. Sealed executable artifacts

Sealed profile additionally requires:

1. No import resolution after admission (closed world proven at build time;
   AOT structural diff — spec #741 — is the build-side evidence).
2. Code pages mapped read-execute only; writable data separated by segment.
3. No symbol-table-dependent behavior at runtime (the manifest *is* the
   symbol surface; abi-checker manifests are build-time artifacts).
4. Where the target explicitly supports a sealed/prelinked actor upgrade, a
   downgrade re-admits the prior artifact through the same chain, including
   current-state compatibility. This is not a cache hit; a sealed static-only
   target may deny live upgrades altogether.

## 5. Failure modes and diagnostics

| Failure | Behavior |
| --- | --- |
| Signature invalid/unresolvable | Reject before mapping; old generation keeps serving |
| Digest mismatch | Reject; report first mismatching segment |
| Envelope non-intersection | Park (deploy-stack mixed-version rules), do not reject the artifact |
| Detected mismatch before execution | Admission fails; candidate identity is burned, not reused |
| Sealed profile with open imports | Reject at admission (build-side bug surfaced late but loudly) |

## 6. Conformance obligations

1. A tamper test: one flipped bit in a code segment fails admission and the
   old generation continues serving.
2. An ordering test: no new-generation mailbox delivery before the full trust
   chain completes (trace-verified).
3. A generation-reuse test: retired generation ids never reappear.
4. On a qualified sealed/prelinked target, downgrade re-admits through the chain,
   allocates a fresh candidate identity and advances the committed revision only
   upon successful publication. On an unsupported target, test explicit denial.
5. All tests bind to the exact build identity of the runtime and artifact.
6. Reject stale candidate publication after abort or STOP; never reopen a stopped actor.
7. Deliver a duplicate completion for an earlier operation in the same generation while a later operation is pinned: the later pin must remain charged.
8. Preserve old heap, mailbox and logical identity on prepublication failure; downgrade after publication is a fresh admitted migration, not an unconditional rollback.

The bounded reference models in conformance #2299 exercise abstract lifecycle and ticket obligations only. The repeated-upgrade model uses candidate identities as abstract generation labels; it does not specify the concrete encoding of Chapter 27's committed route revision. Actual compiler-backed guest execution and authenticated artifact admission remain independent evidence gates.

## 7. Out of scope

- Hot loading of *host* FFI libraries (declared per FFI call, `blocks: true`
  rule; separate trust chain).
- Cross-fleet artifact replication (future; manifest format extends).
- Incremental/delta artifacts (a delta is a distinct artifact with its own
  digest chain, not a patch of a previous one).
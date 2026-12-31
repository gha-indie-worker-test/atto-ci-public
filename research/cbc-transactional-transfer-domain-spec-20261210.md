# Specification-only transfer: a domain-to-evidence vertical slice

Status: DRAFT / RESEARCH PROPOSAL. Captures the missing two-account transfer and specification-driven pipeline in the [December 10 survey](https://chatgpt.com/share/6b1b13be-c4e8-83e8-8b05-c8e1b673b477). Coordinates with [RFC #631](https://github.com/atto-lang/atto-spec/pull/631) and its checked-withdrawal/affine-VC drafts, [#635](https://github.com/atto-lang/atto-spec/pull/635), [#637](https://github.com/atto-lang/atto-spec/issues/637), [#638](https://github.com/atto-lang/atto-spec/issues/638). No syntax ratification, solver implementation, runtime transaction primitive, or guest execution claim.

## 1. Mathematical contract before syntax

The survey's illustrative Money refinement and spec-only transfer used old balances, postconditions for each account, conservation, transactional effects and atomicity. Preserve this intent without introducing keywords or an unsupported distributed transaction guarantee. The scalar withdrawal slice in #631 stays first.

Let M = 2^63 - 1. Let x and y be the initial balances of two distinct account identities, a the requested amount. In mathematical integers, the success domain is 0 <= x,y,a <= M, a <= x, a <= M-y. The unique successful balance pair is (x-a,y+a). Require both in [0,M], exact debit, exact credit and conservation over mathematical integers. The sum may exceed M; computing it in guest i64 without a separate bound or wider representation is not valid. Use a distinct self-transfer policy (reject in this initial slice); reject invalid identities, insufficient funds or destination overflow without visible partial updates. Zero amount is an explicit accepted no-change case for distinct valid accounts.

Existence and uniqueness are separate from candidate satisfaction: for every admissible input there must exist a result pair; for any two admissible result pairs both coordinates must be equal. This is not uniqueness of implementation or timing. Contracts that allow nondeterminism need a different relational policy. Do not accept a contradictory precondition or a conservation-only postcondition as adequate specification.

## 2. Separate obligations and trust

- CBC01/02/06: typed refinement, explicit checked entry, pure postconditions, mathematical/machine range bridge. Old-state snapshot semantics must be reconciled with design-by-contract #211; no new spelling here.
- CBC07/08: reviewed fixed specification, nonvacuity, existence, uniqueness of the success pair, mutation controls; synthesis produces untrusted candidate plus evidence. Timeout, unsupported or unknown is not proof. Never let the candidate rewrite the accepted contract.
- CBC03/04/16: authority to modify both accounts, consumption/borrow safety, cleanup and actor isolation are separate. Atomicity means observers see a legal before/after state at a defined linearization point, not merely that the final sum is correct. A pure balance proof cannot establish it.
- CBC17: durable commit, replay, idempotency and failure model need separate protocol. No promise of global exactly-once delivery, cross-actor atomicity or distributed progress without an explicit implementation and assumptions. Start with one owner of both balances, then model durable boundaries before expanding.
- CBC19: prove/check lowering preserves checked overflow, order, failure and cleanup; run the same admitted source on each applicable backend. No zero-GC or AOT claim from arithmetic proof.

## 3. One reviewed contract, six independently qualified consumers

| Consumer | Required binding and control |
|---|---|
| Candidate implementation | Contract digest + resolved signature; reject candidate that edits or weakens spec. |
| Generated tests | Fixed independent oracle plus boundaries and held-out mutations; never infer completeness from generator. |
| Proof obligations | Typed VC, origin, theory, machine range, assumptions and independent checker identity. |
| Runtime assertions | Checked policy only, preserve error/cleanup order; non-executable predicate must not be silently skipped. |
| Documentation | Contract identity and exact assumptions; output is descriptive, not evidence. |
| Conformance | Pinned guest, compiler/tree/profile, actual steps and observed result; separate host, guest and proof results. |

Every consumer invalidates on changed semantic contract, relevant dependency, target or tool version. Coordinate existing AttoIndex/compiler-native snapshots (#3/#4/#7) and verifier rather than inventing another canonical IR or receipt.

## 4. Proposed acceptance vectors (all TARGET / NOT_EXECUTED)

| ID | Input or mutation | Required result |
|---|---|---|
| TR-01 | x=10,y=4,a=3 | success (7,7) |
| TR-02 | x=0,y=M,a=0 | success unchanged |
| TR-03 | x=M,y=0,a=M | success (0,M) |
| TR-04 | x=3,y=4,a=4 | rejection, unchanged |
| TR-05 | x=10,y=M,a=1 | destination overflow, unchanged |
| TR-06 | negative x, y or a | invalid refinement, unchanged |
| TR-07 | same account identity | explicit rejection in slice |
| TR-08 | debit-only or credit-only mutant | fails coordinate/conservation obligations |
| TR-09 | constant pair or unchanged-pair mutant | fails nonzero transfer control |
| TR-10 | conservation-only postcondition | contract adequacy review rejects ambiguous results |
| TR-11 | requires false | nonvacuity control rejects |
| TR-12 | x=M,y=M,a=0 | success; no overflowing i64 sum assertion |
| TR-13 | failure after proposed debit, before commit | no partial visible update in modeled atomic profile |
| TR-14 | duplicated durable request | protocol-specific idempotency obligation, not scalar proof |
| TR-15 | solver timeout or mismatched certificate | strict obligation unresolved; no strict admission |
| TR-16 | candidate modifies accepted preconditions | reject stale/changed contract identity |

These vectors are not compiler fixtures yet. Formal model/checker, runtime profile and compiler admission remain future reviewed steps; reconcile #271, #424/#425, #455 and #579/#582/#583 before production work. Suggested scope: finish scalar withdrawal first; then prove mathematical transfer; only then qualify one-owner atomic runtime and cross-backend guest behavior. No new repository needed to start.

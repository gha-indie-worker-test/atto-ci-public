# Execution boundary vectors v1

HOST_ONLY. Guest AOT and backend parity remain NOT_EXECUTED. See [spec proposal](https://github.com/atto-lang/atto-spec/pull/1158) and [Rust adapter](https://github.com/atto-lang/atto-source.rs/pull/2365). Tested with atto-source.rs commit a05ba0045d91f546e8c42163fdd94e0bfd35617d.

Run from this directory with a trusted checkout using `sh run.sh /absolute/path/to/atto-source.rs/native/src`. The runner copies the two production modules into a temporary directory and runs their unit tests and the matrix with rustc. No downloads or interpretation of guest code.

## Portable capture vectors

Each decimal mask encodes eight independent input facts, least significant first. They are Send, Sync, ordinary loan, private heap reference, suspension safety, admitted actor representation, scoped immutable lifetime and destination authority. Synthetic combinations test the predicates individually. Each row describes one node with a self edge to test cycle termination.

Read each seven-character output left to right. A one means admit for this partial judgment. A zero means reject.

1. Inline
2. Suspending inline
3. Owned task
4. Suspending owned task
5. Scoped shared task
6. Suspending scoped shared task
7. Actor delivery

The first pair checks only suspension. Owned tasks require Send and exclude loans and private references. Shared tasks require scope, Sync and absence of a private reference. Each suspending variant additionally requires suspension safety. Actor delivery requires authority and a valid representation with neither a loan nor a private reference. Move, copy, sender settlement and dynamic access to resources require separate evidence.

## Replacement schedules

Permute cancellation, physical turn return, last callback return, cleanup attempt, publication attempt and stop exactly once in each actor mode. Verify each prefix against independent return, release, retirement, publication and stop flags. A failed cleanup attempt is not retried. This enumerates 1,440 serializations of six events, not arbitrary interleavings or a proof of scheduler correctness.

## Execution effects

The harness checks 512 directed graphs with three nodes, all eight assignments of native thread versus logical task creation, and all three roots. It compares reachable function summaries and TenantVM admission against an independent transitive closure in 12,288 cases. These are supplied direct effects. Source inference for guest operations remains unqualified.

The imported Rust tests also cover a live host child thread during a local supervisor-actor policy switch, pending failures, replay, abort and preserved restart limits. This does not load new guest code.

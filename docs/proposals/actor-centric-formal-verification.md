# Verifying programs one actor at a time: conformance programs

AI-assisted draft. The proposal, what is already proved and what is not are in
[atto-spec](https://github.com/atto-lang/atto-spec/blob/main/docs/proposals/actor-centric-formal-verification.md).
This page covers conformance work only.

The first programs are in [`fixtures/actor-turns`](../../fixtures/actor-turns).
The Lean and Rust prototypes that used to be here moved to
[`lean/actors`](https://github.com/atto-lang/atto-spec/tree/main/formal/verification/lean/actors)
and [atto-model-checker.rs](https://github.com/atto-lang/atto-model-checker.rs#actor-models),
where the results are stronger.

Still needed, each with a program that must be rejected or must fail:

- **State:** invariant after `init`, deposit overflow, insufficient funds,
  invalid messages.
- **Memory:** aliases across actors, use after a move, escaping borrows,
  reclamation.
- **Concurrency:** cancellation while suspended, callbacks, a deadlock between
  two actors that are each correct.
- **Recovery:** restart, checkpoint and migration, a stale primary.
- **Receipts, once they exist:** forged, stale and swapped ones.

Run the same file on every backend that supports it, and report programs that
were not run as not run. Say whether a result is a proof or a bounded search.

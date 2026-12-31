# Decision 2026-12-22 — Actor-hop fences

**Status:** Normative from 2026-12-22. Closes S-06 and S-57.

## Rule

1. **Sealed state.** Actor state is actor-private. Direct reads/writes
   outside compiler-validated scoped callbacks
   (`handle_state(critical-read|write ...)` or an admitted lexically
   scoped `using`) are compile errors — including inside `receive`,
   `on_start`, and actor methods. The intrinsic is sealed: it cannot be
   overridden or forged. (S-06 closed: `handle_state` is the canonical
   spelling; `state {}` blocks are the declaration form only.)
2. **No state loan crosses an actor hop.** A loan may not escape its
   callback, be serialized, be captured by a child task, or cross a
   suspension without an explicit proven and runtime-enforced safe
   exception.
3. **Messages are the only cross-actor channel.** Sending transfers
   ownership exactly once, at a single linearization point. Admission
   checks type, identity, incarnation, authority, closure state, and
   queue limits; a failed send publishes nothing.
4. **No synchronous actor-method calls.** Calling an actor method
   through an `ActorRef` synchronously is a compile error. Only
   `send` / request messages cross the actor boundary. (S-57 closed.)
5. **ActorRefs address instances.** A reference obtained from `spawn`
   survives restarts of the same instance and fails as `TERMINATED`
   once the instance has ended (decided 2026-11-05).

## Conformance

Negative obligations: `actor-direct-state-access`, `actor-loan-escape`,
`actor-sync-method-call`, `actor-loan-across-suspension`. Positive
obligations require guest execution of send linearization and restart
identity on at least two backends.

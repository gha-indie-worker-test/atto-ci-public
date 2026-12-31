# Candidate retirement authority profiles (host model only)

Do not conflate sealed guest state views with native arena physical cleanup.
The merged sealed-scalar lifecycle corpus (conformance #922) denies old guest
read/write views immediately on STOP, and separately observes physical quiescence.
The merged five-counter induction (#769) assumes valid settlements and no new
obligations after sealing. Neither certifies an implementation.

The current .NET ActorArena.cs (inspected blob bf303268de96b4bcb2c9d3987b29e123c579958c)
has a separate physical-turn validator and an admission-open check. Existing
turns can read, write or drop existing native allocations subject to ordinary
loan/handle checks; new allocations, loans and lifetime pins require admission.
Its raw arena API must not be treated as guest sealed-state authority.
Java #898 concerns lifetime-only pin cleanup, not guest read/write permissions.

This model proposes two explicit observation profiles, not a language change:
- sealed-state: no guest reads/writes/drop after STOP;
- admitted-arena-turn: existing physical turn may use existing allocation,
  with no new allocation, loan, turn or pin after STOP.

Both require terminal quiescence, released owners, successful scrub and exactly
one refund. Failed scrub preserves charges. Model quiescence is an explicit
observation; it does not imply all backends expose the same method or transition.
The separate profiles are deliberately not interchangeable. No backend is
certified, and no liveness, fairness, atomicity or compiler refinement is claimed.

Run: node formal/actor-loan-ticket-retirement-profiles.mjs

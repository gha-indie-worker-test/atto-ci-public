# Progressive correctness as an Atto design pillar

Candidate decision extending [the charter](correctness-by-construction-v1.md),
[refinements](cbc-refinement-construction-v1.md), [linear transitions](cbc-typestate-linear-v1.md)
and [effect closure](cbc-effect-closure-v1.md). No grammar change or implementation claim.
The shared semantic front end owns the rules. Each backend must preserve them or report
unsupported before emission. Mini can use the static subset without linking a solver or actor runtime.

## What must be true when an actor becomes visible?

Consider a service with a user identity, a validated port and a single registration permit.
A restore, reflective factory and ordinary constructor must pass the same publication gate.

1. **Representation.** Keep constructing, live, aborted and closed states separate. Only
   the live variant exposes a usable handle. Require the correct nominal identity even
   when the order and user IDs share layout. Transparent aliases preserve identity.
2. **Construction.** Track definitely initialized fields by intersection and possibly
   written finals by union at reachable joins. Iterate loops to a fixed point. Read only
   definite fields and write a final only if absent from the possible set. Check the RHS
   before marking its destination. A failing exit cannot leak self through closures,
   dispatch, mailboxes, callbacks or the registry.
3. **Transition.** Validate the wide input before narrowing to a port in 1..65535.
   Freeze the checked value or tie evidence to its exact revision. Atomically publish
   the complete state and transfer the permit. A cancellation that wins before publication
   transfers it to cleanup. After publication cancellation belongs to the live lifecycle.
4. **Capability.** A single owner may consume the permit. Check revocation, current
   incarnation and external authority at use. Never restore authority from a serialized tag.
5. **Verification.** Bind evidence to the predicate, typed value, arithmetic mode, dependency
   revisions and target semantics. A mutable alias, unknown call or suspension invalidates
   affected facts unless exclusivity or preservation is established. Prevent revision reuse
   while evidence survives. A stale proof cannot suppress a check.

The executable companion explores 52 reachable states across 12 event choices per state.
It models one actor, two port values, at most one replacement, atomic steps and one permit.
Removing revision comparison admits user → valid → validate → replace → publish.
Cancellation, failure and recovery preserve the accounting invariant that outstanding
ownership plus settlements equals one. This safety check cannot establish eventual cleanup,
crash durability, concurrent atomicity or compiler soundness.

## Shared acceptance matrix

Each row specifies a positive control and a failure witness for future guest qualification.
Use existing brand, constructor and protocol contracts where applicable. A proposed feature
has no new source spelling until grammar review.

| Wave | Rule | Accept | Reject or fail safely |
| --- | --- | --- | --- |
| P0 | ADT coverage | All variants handled, payload accessed under its case | Missing variant, guard-only coverage, impossible payload access or dead arm per diagnostic policy |
| P0 | Initialization | Both branches assign once | Missing arm, loop reassign, early read or escaping self |
| P0 | Identity | Pass the required brand | Different brand with identical fields |
| P0 | Construction | Restore validated complete state | Reject zero, 65536 or broken snapshot before registration |
| P0 | Typestate | Consume open handle to close | Reuse moved handle or read closed successor |
| P1 | Flow facts | Carry nonzero down the true edge | Drop at join with zero or mutation, retain independent signed overflow checks |
| P1 | Dimensions | Multiply 3×4 by 4×2 | Reject 3×4 by 5×2, overflow in extent products or unsupported const predicates |
| P1 | Units | Subtract two compatible temperature points to get a difference | Implicit energy to torque, mixed clocks or currencies |
| P1 | Effects | Known callback within ceiling | Transitively suspending callback in synchronous slot, hidden allocation in no-alloc scope |
| P1 | Linear resources | Transfer obligation to cleanup on unwind | Leak on cancellation, duplicate settlement or move during a loan |
| P1 | Authority | Borrow scoped read permission | Write with read token or exercise expired authority |
| P2 | Machines | Pay pending order with receipt | Ship unpaid order or cancel shipped order |
| P2 | Sessions | Authenticate then issue request | Wrong direction, use after logout or abandon required reply |
| P2 | Contracts and SMT | Establish precondition and check all normal returns against old state | False postcondition, timeout in proof-required scope or inconsistent assumptions used as proof |
| P3 | Evidence | Search immutable sorted view using its comparator | Reuse after mutation or comparator change |
| P3 | Distribution | Retry deduplicated operation in same epoch | Stale epoch, conflicting replay, incompatible version or resurrection |

## Admission and cost

Mandatory safety applies in every profile. Check known invalid constants at compilation.
For unknown dynamic input provide an explicit fallible boundary. A checked contract may
retain a runtime guard only where specified and permitted by the effect ceiling. In a
proof-required scope reject unknown, timeout, missing evidence and unsupported theories.
Keep externally assumed claims separate until independently checked. Report the source
span, obligation, invalidating operation and an actionable repair.

Generate obligations from typed control flow before target lowering. Use decidable
integer constraints first, with explicit widths and overflow semantics. Treat floating
NaN and infinity separately. Validate proof reuse after optimization. Use state exploration
for protocols with explicit bounds and fairness assumptions. Keep solver selection optional.

Place scalar bounds, finite numbers and phantom identities in core, nonempty, unique
and sorted containers in alloc, and validated addresses, paths, sessions and transactions
in std. Expose checked factories and preservation-aware edits. On rejected mutation retain
the old value or consume it with an explicit error disposition. Erase only static evidence.
Check ABI size, alignment, generated branches and allocations against an equivalent
unwrapped AOT control. Retain dynamic checks and cleanup without requiring a GC thread.

## Release evidence

Record compiler revision, fixture digest, target, profile, scheduler mode, actual diagnostic,
artifact disposition and guest result independently. Run identical sources on native,
managed, WebAssembly and embedded targets where supported, including single and multi-thread
guest schedules for actors. Exercise cancellation at each stackless suspension boundary.
A parser failure cannot discharge a semantic rejection. A preflight cannot establish
execution. Keep missing runs and unsupported features visible. Require separate evidence
for an invalid runtime input producing a typed error without partial publication.

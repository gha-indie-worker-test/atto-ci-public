# Reusable contracts and budgets — draft

Companion to #579 and #571–573. Candidate syntax only:

~~~atto
define budget SmallWorker as
    memory_bytes 1048576
    mailbox_capacity 128
end

define contract SafeWorker as
    guarantees [memory_safe, actor_state_isolated]
    budget SmallWorker
end
~~~

A contract is immutable compile-time metadata, not executable code or an authority grant. Use-site syntax remains open pending grammar review. Composition intersects permitted effects and authority ceilings, conjoins guarantees, and takes the tighter compatible upper budget bound. Contradictory requirements reject; never silently discard a clause. Required capabilities are obligations, not ceilings: composition unions required capabilities, then checks them against the effective ceiling. Recursive contract references reject initially.

Budgets specify units, accounting domain, lifetime, and whether bounds apply per invocation, actor, or subtree. Parallel work must account for aggregate live memory; sequential peak memory is not necessarily additive. Unknown bounds cannot satisfy strict admission. No allocation or scheduling guarantee is implied by a declaration alone.

Preconditions and postconditions use a restricted pure, total predicate language initially. Invariants hold at explicitly defined observation boundaries, including actor publication and state-loan release. Exceptional and cancellation exits have separately specified obligations. Runtime checks cannot substitute for a required static proof.

Fixtures: conflicting clauses, cyclic references, authority ceiling violation, overflow, parallel budget accounting, invariant failure on cleanup, unsupported predicates. No syntax ratification or implementation claim.
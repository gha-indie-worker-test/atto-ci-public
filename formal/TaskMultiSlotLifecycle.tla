---- MODULE TaskMultiSlotLifecycle ----
EXTENDS Naturals, FiniteSets
CONSTANTS Slots, MaxGen, MaxTicket, Mutation
VARIABLES phase, gen, ticket, pinned, settlements, cleanups, issued, bad
vars == <<phase,gen,ticket,pinned,settlements,cleanups,issued,bad>>
Phases == {"ready","running","waiting","done","cancelled","retired"}
Terminal(s) == phase[s] \in {"done","cancelled"}
Token(s) == [slot |-> s, generation |-> gen[s], sequence |-> ticket[s]]
Tokens == [slot: Slots, generation: 1..MaxGen, sequence: 1..MaxTicket]
Init ==
  /\ phase = [s \in Slots |-> "ready"]
  /\ gen = [s \in Slots |-> 1]
  /\ ticket = [s \in Slots |-> 0]
  /\ pinned = [s \in Slots |-> FALSE]
  /\ settlements = [s \in Slots |-> 0]
  /\ cleanups = [s \in Slots |-> 0]
  /\ issued = {}
  /\ bad = FALSE

Start(s) ==
  /\ phase[s] = "ready" /\ ~pinned[s]
  /\ phase' = [phase EXCEPT ![s] = "running"]
  /\ pinned' = [pinned EXCEPT ![s] = TRUE]
  /\ UNCHANGED <<gen,ticket,settlements,cleanups,issued,bad>>

Park(s) ==
  /\ phase[s] = "running" /\ pinned[s] /\ ticket[s] < MaxTicket
  /\ phase' = [phase EXCEPT ![s] = "waiting"]
  /\ pinned' = [pinned EXCEPT ![s] = FALSE]
  /\ ticket' = [ticket EXCEPT ![s] = @+1]
  /\ issued' = issued \cup {[slot |-> s, generation |-> gen[s],
                            sequence |-> ticket[s]+1]}
  /\ UNCHANGED <<gen,settlements,cleanups,bad>>

ValidWake(s,t) == t = Token(s)
Wake(s,t) ==
  /\ phase[s] = "waiting" /\ ~pinned[s] /\ t \in issued
  /\ (ValidWake(s,t)
      \/ (Mutation = "cross-slot" /\ t.generation = gen[s] /\ t.sequence = ticket[s])
      \/ (Mutation = "stale-gen" /\ t.slot = s /\ t.sequence = ticket[s])
      \/ (Mutation = "stale-ticket" /\ t.slot = s /\ t.generation = gen[s]))
  /\ phase' = [phase EXCEPT ![s] = "ready"]
  /\ bad' = (bad \/ ~ValidWake(s,t))
  /\ UNCHANGED <<gen,ticket,pinned,settlements,cleanups,issued>>

Complete(s) ==
  /\ phase[s] = "running" /\ pinned[s]
  /\ phase' = [phase EXCEPT ![s] = "done"]
  /\ settlements' = [settlements EXCEPT ![s] = @+1]
  /\ UNCHANGED <<gen,ticket,pinned,cleanups,issued,bad>>

Cancel(s) ==
  /\ (phase[s] \in {"ready","running","waiting"}
      \/ (Mutation = "double-settle" /\ Terminal(s)))
  /\ settlements[s] < 2
  /\ phase' = [phase EXCEPT ![s] = "cancelled"]
  /\ settlements' = [settlements EXCEPT ![s] = @+1]
  /\ UNCHANGED <<gen,ticket,pinned,cleanups,issued,bad>>

Release(s) ==
  /\ Terminal(s) /\ pinned[s]
  /\ pinned' = [pinned EXCEPT ![s] = FALSE]
  /\ UNCHANGED <<phase,gen,ticket,settlements,cleanups,issued,bad>>

\* Exactly one implicit registered cleanup per incarnation in this slice.
Cleanup(s) ==
  /\ Terminal(s) /\ ~pinned[s]
  /\ (cleanups[s] = 0 \/ (Mutation = "duplicate-cleanup" /\ cleanups[s] = 1))
  /\ cleanups' = [cleanups EXCEPT ![s] = @+1]
  /\ UNCHANGED <<phase,gen,ticket,pinned,settlements,issued,bad>>

Retire(s) ==
  /\ Terminal(s) /\ cleanups[s] = 1
  /\ (~pinned[s] \/ Mutation = "pinned-retire")
  /\ phase' = [phase EXCEPT ![s] = "retired"]
  /\ UNCHANGED <<gen,ticket,pinned,settlements,cleanups,issued,bad>>

\* A mutant may bypass the cleanup pin as well, so a real pinned retire
\* witness does not depend on unreachable cleaned+running combinations.
UnsafeRetire(s) ==
  /\ Mutation = "pinned-retire" /\ Terminal(s) /\ pinned[s]
  /\ phase' = [phase EXCEPT ![s] = "retired"]
  /\ UNCHANGED <<gen,ticket,pinned,settlements,cleanups,issued,bad>>

Reuse(s) ==
  /\ phase[s] = "retired" /\ gen[s] < MaxGen
  /\ phase' = [phase EXCEPT ![s] = "ready"]
  /\ gen' = [gen EXCEPT ![s] = @+1]
  /\ ticket' = [ticket EXCEPT ![s] = 0]
  /\ settlements' = [settlements EXCEPT ![s] = 0]
  /\ cleanups' = [cleanups EXCEPT ![s] = 0]
  /\ UNCHANGED <<pinned,issued,bad>>

Next ==
  \E s \in Slots :
     Start(s) \/ Park(s) \/ (\E t \in issued : Wake(s,t))
     \/ Complete(s) \/ Cancel(s) \/ Release(s) \/ Cleanup(s)
     \/ Retire(s) \/ UnsafeRetire(s) \/ Reuse(s)

TypeOK ==
  /\ phase \in [Slots -> Phases]
  /\ gen \in [Slots -> 1..MaxGen]
  /\ ticket \in [Slots -> 0..MaxTicket]
  /\ pinned \in [Slots -> BOOLEAN]
  /\ settlements \in [Slots -> 0..2]
  /\ cleanups \in [Slots -> 0..2]
  /\ issued \subseteq Tokens
  /\ bad \in BOOLEAN
WakeFence == ~bad
OneSettlement ==
  \A s \in Slots :
    settlements[s] = (IF Terminal(s) \/ phase[s] = "retired" THEN 1 ELSE 0)
CleanupOnce == \A s \in Slots : cleanups[s] <= 1
QuiescentRetire ==
  \A s \in Slots : phase[s] = "retired" => (~pinned[s] /\ cleanups[s] = 1)
PinDiscipline ==
  \A s \in Slots :
    /\ (phase[s] = "running" => pinned[s])
    /\ (pinned[s] => phase[s] \in {"running","done","cancelled"})
====

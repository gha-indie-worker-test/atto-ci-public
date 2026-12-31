---------------- MODULE AttoToolAdmissionCAS ----------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS Capacity, Cost1, Cost2
ASSUME Capacity \in Nat /\ Cost1 \in Nat /\ Cost2 \in Nat

Clients == {1, 2}
VARIABLES used, version, phase, seenUsed, seenVersion, result

vars == <<used, version, phase, seenUsed, seenVersion, result>>

Init ==
  /\ used = 0
  /\ version = 0
  /\ phase = [c \in Clients |-> "load"]
  /\ seenUsed = [c \in Clients |-> 0]
  /\ seenVersion = [c \in Clients |-> 0]
  /\ result = [c \in Clients |-> "pending"]

Cost(c) == IF c = 1 THEN Cost1 ELSE Cost2

Load(c) ==
  /\ phase[c] = "load"
  /\ seenUsed' = [seenUsed EXCEPT ![c] = used]
  /\ seenVersion' = [seenVersion EXCEPT ![c] = version]
  /\ phase' = [phase EXCEPT ![c] = "cas"]
  /\ UNCHANGED <<used, version, result>>

CASRejectStale(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] # version
  /\ phase' = [phase EXCEPT ![c] = "load"]
  /\ UNCHANGED <<used, version, seenUsed, seenVersion, result>>

CASAdmit(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] = version
  /\ Cost(c) > 0
  /\ Cost(c) <= Capacity - seenUsed[c]
  /\ used' = used + Cost(c)
  /\ version' = version + 1
  /\ phase' = [phase EXCEPT ![c] = "done"]
  /\ result' = [result EXCEPT ![c] = "admitted"]
  /\ UNCHANGED <<seenUsed, seenVersion>>

CASRejectCapacity(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] = version
  /\ ~(Cost(c) > 0 /\ Cost(c) <= Capacity - seenUsed[c])
  /\ phase' = [phase EXCEPT ![c] = "done"]
  /\ result' = [result EXCEPT ![c] = "rejected"]
  /\ UNCHANGED <<used, version, seenUsed, seenVersion>>

Step(c) == Load(c) \/ CASRejectStale(c) \/ CASAdmit(c) \/ CASRejectCapacity(c)

Next == \E c \in Clients: Step(c)

Done == \A c \in Clients: phase[c] = "done"

FairSpec == Init /\ [][Next]_vars /\
  \A c \in Clients: WF_vars(Step(c))

Progress == <>Done

TypeOK ==
  /\ used \in 0..Capacity
  /\ version \in Nat
  /\ phase \in [Clients -> {"load", "cas", "done"}]
  /\ result \in [Clients -> {"pending", "admitted", "rejected"}]

Conservation ==
  used = (IF result[1] = "admitted" THEN Cost1 ELSE 0)
       + (IF result[2] = "admitted" THEN Cost2 ELSE 0)

Spec == Init /\ [][Next]_vars

=============================================================================

---------------- MODULE AttoToolSingleUseApprovalCAS ----------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS Capacity, Cost1, Cost2
ASSUME Capacity \in Nat /\ Cost1 \in Nat /\ Cost2 \in Nat

Clients == {1, 2}
VARIABLES used, version, token, phase, seenUsed, seenVersion, seenToken, result
vars == <<used, version, token, phase, seenUsed, seenVersion, seenToken, result>>

Init ==
  /\ used = 0
  /\ version = 0
  /\ token = TRUE
  /\ phase = [c \in Clients |-> "load"]
  /\ seenUsed = [c \in Clients |-> 0]
  /\ seenVersion = [c \in Clients |-> 0]
  /\ seenToken = [c \in Clients |-> FALSE]
  /\ result = [c \in Clients |-> "pending"]

Cost(c) == IF c = 1 THEN Cost1 ELSE Cost2
Load(c) ==
  /\ phase[c] = "load"
  /\ seenUsed' = [seenUsed EXCEPT ![c] = used]
  /\ seenVersion' = [seenVersion EXCEPT ![c] = version]
  /\ seenToken' = [seenToken EXCEPT ![c] = token]
  /\ phase' = [phase EXCEPT ![c] = "cas"]
  /\ UNCHANGED <<used, version, token, result>>

RetryStale(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] # version
  /\ phase' = [phase EXCEPT ![c] = "load"]
  /\ UNCHANGED <<used, version, token, seenUsed, seenVersion, seenToken, result>>

Admit(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] = version
  /\ seenToken[c] = TRUE
  /\ token = TRUE
  /\ Cost(c) > 0
  /\ Cost(c) <= Capacity - seenUsed[c]
  /\ used' = used + Cost(c)
  /\ version' = version + 1
  /\ token' = FALSE
  /\ phase' = [phase EXCEPT ![c] = "done"]
  /\ result' = [result EXCEPT ![c] = "admitted"]
  /\ UNCHANGED <<seenUsed, seenVersion, seenToken>>

Reject(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] = version
  /\ ~(seenToken[c] /\ token /\ Cost(c) > 0 /\ Cost(c) <= Capacity - seenUsed[c])
  /\ phase' = [phase EXCEPT ![c] = "done"]
  /\ result' = [result EXCEPT ![c] = "rejected"]
  /\ UNCHANGED <<used, version, token, seenUsed, seenVersion, seenToken>>

Step(c) == Load(c) \/ RetryStale(c) \/ Admit(c) \/ Reject(c)
Next == \E c \in Clients: Step(c)
Done == \A c \in Clients: phase[c] = "done"
TypeOK ==
  /\ used \in 0..Capacity
  /\ version \in Nat
  /\ token \in BOOLEAN
  /\ phase \in [Clients -> {"load", "cas", "done"}]
  /\ result \in [Clients -> {"pending", "admitted", "rejected"}]
Conservation ==
  used = (IF result[1] = "admitted" THEN Cost1 ELSE 0)
       + (IF result[2] = "admitted" THEN Cost2 ELSE 0)
AtMostOneApproval == Cardinality({c \in Clients : result[c] = "admitted"}) <= 1
ApprovalConsumed == token = (Cardinality({c \in Clients : result[c] = "admitted"}) = 0)
FairSpec == Init /\ [][Next]_vars /\ \A c \in Clients: WF_vars(Step(c))
Progress == <>Done
=============================================================================

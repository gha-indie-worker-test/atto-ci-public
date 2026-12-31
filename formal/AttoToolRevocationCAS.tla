---------------- MODULE AttoToolRevocationCAS ----------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS Capacity, Cost1, Cost2
ASSUME Capacity \in Nat /\ Cost1 \in Nat /\ Cost2 \in Nat
Clients == {1, 2}

VARIABLES used, version, policyGen, revoked, token,
          phase, seenUsed, seenVersion, seenGen, seenToken,
          result, commitGen, revokedAtVersion
vars == <<used, version, policyGen, revoked, token,
          phase, seenUsed, seenVersion, seenGen, seenToken,
          result, commitGen, revokedAtVersion>>

Init ==
  /\ used = 0
  /\ version = 0
  /\ policyGen = 0
  /\ revoked = FALSE
  /\ token = TRUE
  /\ phase = [c \in Clients |-> "load"]
  /\ seenUsed = [c \in Clients |-> 0]
  /\ seenVersion = [c \in Clients |-> 0]
  /\ seenGen = [c \in Clients |-> 0]
  /\ seenToken = [c \in Clients |-> FALSE]
  /\ result = [c \in Clients |-> "pending"]
  /\ commitGen = [c \in Clients |-> -1]
  /\ revokedAtVersion = -1

Cost(c) == IF c = 1 THEN Cost1 ELSE Cost2

Load(c) ==
  /\ phase[c] = "load"
  /\ seenUsed' = [seenUsed EXCEPT ![c] = used]
  /\ seenVersion' = [seenVersion EXCEPT ![c] = version]
  /\ seenGen' = [seenGen EXCEPT ![c] = policyGen]
  /\ seenToken' = [seenToken EXCEPT ![c] = token]
  /\ phase' = [phase EXCEPT ![c] = "cas"]
  /\ UNCHANGED <<used, version, policyGen, revoked, token,
                  result, commitGen, revokedAtVersion>>

RetryStale(c) ==
  /\ phase[c] = "cas"
  /\ (seenVersion[c] # version \/ seenGen[c] # policyGen)
  /\ phase' = [phase EXCEPT ![c] = "load"]
  /\ UNCHANGED <<used, version, policyGen, revoked, token,
                  seenUsed, seenVersion, seenGen, seenToken,
                  result, commitGen, revokedAtVersion>>

Admit(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] = version
  /\ seenGen[c] = policyGen
  /\ ~revoked
  /\ token
  /\ seenToken[c]
  /\ Cost(c) > 0
  /\ Cost(c) <= Capacity - seenUsed[c]
  /\ used' = used + Cost(c)
  /\ version' = version + 1
  /\ token' = FALSE
  /\ phase' = [phase EXCEPT ![c] = "done"]
  /\ result' = [result EXCEPT ![c] = "admitted"]
  /\ commitGen' = [commitGen EXCEPT ![c] = policyGen]
  /\ UNCHANGED <<policyGen, revoked, seenUsed, seenVersion,
                  seenGen, seenToken, revokedAtVersion>>

Reject(c) ==
  /\ phase[c] = "cas"
  /\ seenVersion[c] = version
  /\ seenGen[c] = policyGen
  /\ (revoked \/ ~token \/ ~seenToken[c] \/
      ~(Cost(c) > 0 /\ Cost(c) <= Capacity - seenUsed[c]))
  /\ phase' = [phase EXCEPT ![c] = "done"]
  /\ result' = [result EXCEPT ![c] = "rejected"]
  /\ UNCHANGED <<used, version, policyGen, revoked, token,
                  seenUsed, seenVersion, seenGen, seenToken,
                  commitGen, revokedAtVersion>>

Revoke ==
  /\ ~revoked
  /\ revoked' = TRUE
  /\ policyGen' = policyGen + 1
  /\ token' = FALSE
  /\ revokedAtVersion' = version
  /\ UNCHANGED <<used, version, phase, seenUsed, seenVersion,
                  seenGen, seenToken, result, commitGen>>

Step(c) == Load(c) \/ RetryStale(c) \/ Admit(c) \/ Reject(c)
Next == (\E c \in Clients: Step(c)) \/ Revoke
Done == revoked /\ \A c \in Clients: phase[c] = "done"

TypeOK ==
  /\ used \in 0..Capacity
  /\ version \in Nat
  /\ policyGen \in Nat
  /\ revoked \in BOOLEAN
  /\ token \in BOOLEAN
  /\ phase \in [Clients -> {"load", "cas", "done"}]
  /\ result \in [Clients -> {"pending", "admitted", "rejected"}]

Conservation ==
  used = (IF result[1] = "admitted" THEN Cost1 ELSE 0) +
         (IF result[2] = "admitted" THEN Cost2 ELSE 0)

OneShot == Cardinality({c \in Clients : result[c] = "admitted"}) <= 1
RevocationFence ==
  revoked => token = FALSE
NoPostRevokeAdmission ==
  \A c \in Clients:
    result[c] = "admitted" => commitGen[c] < policyGen \/ ~revoked

Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ WF_vars(Revoke) /\
  \A c \in Clients: WF_vars(Step(c))
Progress == <>Done
=============================================================================

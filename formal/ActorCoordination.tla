---------------- MODULE ActorCoordination ----------------
EXTENDS Naturals, FiniteSets

Participants == {1,2,3}
VARIABLES intents, votes, decision, delivered, epoch, writer, accepted
vars == <<intents,votes,decision,delivered,epoch,writer,accepted>>

Init ==
  /\ intents = {} /\ votes = {} /\ delivered = {}
  /\ decision = "open"
  /\ epoch = 1 /\ writer = 1 /\ accepted = {}

Prepare(p) ==
  /\ decision = "open"
  /\ intents' = intents \cup {p}
  /\ UNCHANGED <<votes,decision,delivered,epoch,writer,accepted>>

Vote(p) ==
  /\ decision = "open" /\ p \in intents
  /\ votes' = votes \cup {p}
  /\ UNCHANGED <<intents,decision,delivered,epoch,writer,accepted>>

Decide(d) ==
  /\ decision = "open"
  /\ (d = "abort" \/ votes = Participants)
  /\ decision' = d
  /\ UNCHANGED <<intents,votes,delivered,epoch,writer,accepted>>

Recover(p) ==
  /\ decision = "commit" /\ p \in intents
  /\ delivered' = delivered \cup {p}
  /\ UNCHANGED <<intents,votes,decision,epoch,writer,accepted>>

Transfer ==
  /\ epoch < 3 /\ epoch' = epoch + 1
  /\ UNCHANGED <<intents,votes,decision,delivered,writer,accepted>>

Refresh ==
  /\ writer' = epoch
  /\ UNCHANGED <<intents,votes,decision,delivered,epoch,accepted>>

Publish ==
  /\ writer = epoch
  /\ accepted' = accepted \cup {<<writer,epoch>>}
  /\ UNCHANGED <<intents,votes,decision,delivered,epoch,writer>>

Next ==
  \/ \E p \in Participants : Prepare(p) \/ Vote(p) \/ Recover(p)
  \/ \E d \in {"commit","abort"} : Decide(d)
  \/ Transfer \/ Refresh \/ Publish

Spec == Init /\ [][Next]_vars
PreparedBeforeVote == votes \subseteq intents
Unanimity == decision = "commit" => votes = Participants
Delivery == delivered # {} => decision = "commit" /\ delivered \subseteq intents
Fenced == \A pair \in accepted : pair[1] = pair[2]
Terminal == [][decision # "open" => decision' = decision]_vars
=========================================================

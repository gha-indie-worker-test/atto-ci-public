---- MODULE AttoToolReservationLifecycle ----
EXTENDS Integers, FiniteSets, TLC
CONSTANT Cap, Cost1, Cost2
Costs == <<Cost1, Cost2>>
VARIABLE s
Clients == 1..2
Epochs == 0..1
Blank == [phase |-> 0, epoch |-> -1, gen |-> -1, handle |-> 0,
          charged |-> 0, released |-> FALSE]
Init == s = [epoch |-> 0, policy |-> 0, token |-> TRUE, gen |-> 0,
             slot |-> 0, used |-> 0, admitted |-> [e \in Epochs |-> 0],
             clients |-> [i \in Clients |-> Blank]]
Revoke == /\ s.policy = 0
          /\ s' = [s EXCEPT !.policy = 1, !.epoch = 1, !.token = FALSE]
Reissue == /\ s.policy = 1
           /\ s' = [s EXCEPT !.policy = 2, !.token = TRUE]
Load(i) == /\ s.clients[i].phase = 0
           /\ s' = [s EXCEPT !.clients[i].phase = 1,
                           !.clients[i].epoch = s.epoch,
                           !.clients[i].gen = s.gen]
Fresh(i) == s.clients[i].epoch = s.epoch /\ s.clients[i].gen = s.gen
Allowed(i) == s.policy # 1 /\ s.token /\ s.slot = 0
              /\ Costs[i] > 0 /\ Costs[i] <= Cap - s.used
Retry(i) == /\ s.clients[i].phase = 1 /\ ~Fresh(i)
            /\ s' = [s EXCEPT !.clients[i].phase = 0]
Admit(i) == /\ s.clients[i].phase = 1 /\ Fresh(i) /\ Allowed(i)
            /\ s' = [s EXCEPT !.token = FALSE, !.gen = @ + 1,
                            !.slot = i, !.used = @ + Costs[i],
                            !.admitted[s.epoch] = @ + 1,
                            !.clients[i].phase = 2,
                            !.clients[i].handle = s.gen + 1,
                            !.clients[i].charged = Costs[i]]
Reject(i) == /\ s.clients[i].phase = 1 /\ Fresh(i) /\ ~Allowed(i)
             /\ s' = [s EXCEPT !.clients[i].phase = 2]
Valid(i) == s.slot = i /\ s.clients[i].handle = s.gen
            /\ s.clients[i].handle > 0 /\ ~s.clients[i].released
Release(i) == /\ Valid(i)
              /\ s' = [s EXCEPT !.used = @ - s.clients[i].charged,
                              !.slot = 0, !.clients[i].released = TRUE]
DeniedRelease(i) == /\ s.clients[i].handle > 0 /\ ~Valid(i) /\ UNCHANGED s
Next == Revoke \/ Reissue \/ \E i \in Clients:
        Load(i) \/ Retry(i) \/ Admit(i) \/ Reject(i) \/ Release(i) \/ DeniedRelease(i)
Spec == Init /\ [][Next]_s
Active == {i \in Clients: s.clients[i].handle > 0 /\ ~s.clients[i].released}
Charge(i) == IF i \in Active THEN s.clients[i].charged ELSE 0
Safety == /\ s.used \in 0..Cap
          /\ Cardinality(Active) <= 1
          /\ s.used = Charge(1) + Charge(2)
          /\ (s.slot = 0) = (Active = {})
          /\ \A i \in Active: s.slot = i /\ s.clients[i].handle = s.gen
          /\ \A e \in Epochs: s.admitted[e] \in 0..1
          /\ s.gen = s.admitted[0] + s.admitted[1]
          /\ s.token = (s.policy # 1 /\ s.admitted[s.epoch] = 0)
          /\ \A i \in Clients: s.clients[i].handle > 0 =>
               s.clients[i].gen + 1 = s.clients[i].handle
====

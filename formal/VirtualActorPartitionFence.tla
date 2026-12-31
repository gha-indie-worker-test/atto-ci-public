---- MODULE VirtualActorPartitionFence ----
EXTENDS Naturals, FiniteSets
CONSTANTS MaxGen, MaxWrites, Mode
Nodes == {1, 2}
VARIABLES owner, gen, phase, token, local, connected, writes, last
vars == <<owner, gen, phase, token, local, connected, writes, last>>

Init ==
    /\ owner = 0 /\ gen = 0 /\ phase = "idle"
    /\ token = [n \in Nodes |-> 0]
    /\ local = [n \in Nodes |-> "none"]
    /\ connected = Nodes
    /\ writes = 0
    /\ last = <<0, 0, 0, 0, "idle">>

Toggle(n) ==
    /\ connected' = IF n \in connected THEN connected \ {n}
                    ELSE connected \cup {n}
    /\ UNCHANGED <<owner, gen, phase, token, local, writes, last>>

Reserve(n) ==
    /\ owner = 0 /\ gen < MaxGen /\ n \in connected
    /\ owner' = n /\ gen' = gen + 1 /\ phase' = "reserved"
    /\ token' = [token EXCEPT ![n] = gen + 1]
    /\ local' = [local EXCEPT ![n] = "reserved"]
    /\ UNCHANGED <<connected, writes, last>>

Restore(n) ==
    /\ owner = n /\ phase = "reserved" /\ token[n] = gen
    /\ n \in connected /\ local[n] = "reserved"
    /\ local' = [local EXCEPT ![n] = "restored"]
    /\ UNCHANGED <<owner, gen, phase, token, connected, writes, last>>

Publish(n) ==
    /\ owner = n /\ phase = "reserved" /\ token[n] = gen /\ n \in connected
    /\ (local[n] = "restored" \/ Mode = "early")
    /\ phase' = "live"
    /\ UNCHANGED <<owner, gen, token, local, connected, writes, last>>

Fence ==
    /\ owner # 0
    /\ owner' = 0 /\ phase' = "idle"
    \* Disconnected hosts retain their cached tokens and restored local state.
    /\ UNCHANGED <<gen, token, local, connected, writes, last>>

Write(n) ==
    /\ n \in connected /\ local[n] = "restored" /\ writes < MaxWrites
    /\ ((owner = n /\ token[n] = gen /\ phase = "live") \/ (Mode = "stale" /\ owner # n /\ phase = "live" /\ token[n] < gen))
    /\ writes' = writes + 1
    /\ last' = <<n, token[n], owner, gen, phase>>
    /\ UNCHANGED <<owner, gen, phase, token, local, connected>>

Next == Fence \/ \E n \in Nodes :
    Toggle(n) \/ Reserve(n) \/ Restore(n) \/ Publish(n) \/ Write(n)
Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ owner \in Nodes \cup {0}
    /\ gen \in 0..MaxGen
    /\ phase \in {"idle", "reserved", "live"}
    /\ token \in [Nodes -> 0..MaxGen]
    /\ local \in [Nodes -> {"none", "reserved", "restored"}]
    /\ connected \subseteq Nodes
    /\ writes \in 0..MaxWrites
    /\ last \in (Nodes \cup {0}) \X (0..MaxGen) \X (Nodes \cup {0})
                \X (0..MaxGen) \X {"idle", "reserved", "live"}

DirectoryOK ==
    IF owner = 0 THEN phase = "idle"
    ELSE phase # "idle" /\ token[owner] = gen

RestoredBeforePublish ==
    IF phase = "live" THEN local[owner] = "restored" ELSE TRUE

AuthoritativeWrite ==
    IF last[1] = 0 THEN writes = 0
    ELSE last[1] = last[3] /\ last[2] = last[4] /\ last[5] = "live"

\* Expected-failure reachability checks ensure the safe model can actually
\* migrate across hosts while a stale token survives and can commit new work.
NoMigrationWitness ==
    ~(owner = 2 /\ phase = "live" /\ token[1] > 0 /\ token[1] < gen
      /\ local[1] = "restored" /\ 1 \notin connected)
NoWriteWitness == writes = 0
====

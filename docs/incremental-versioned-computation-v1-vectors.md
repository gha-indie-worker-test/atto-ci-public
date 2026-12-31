# Draft executable fixture design: incremental computation

AI-authored (OpenAI ChatGPT). Tracks #2385 and #2387; specification at atto-lang/atto-spec#1063. These are test vectors, not executed fixtures.

| ID | Input / operation | Expected |
|---|---|---|
| INC-001 | empty weighted collection | sum 0 |
| INC-002 | add (a,10) weight 2 | sum 20 |
| INC-003 | retract (a,10) weight 1 | sum 10 |
| INC-004 | retract remaining (a,10), add (a,15) | sum 15 |
| INC-005 | join key k weights 2 and 3 | joined weight 6 |
| INC-006 | retract one left occurrence | joined weight 3 |
| INC-007 | lookup absent key, insert key | dependent result invalidated |
| INC-008 | graph a→b→c, delete b→c | a→c no longer reachable |
| INC-009 | fork snapshot sum 15; add 7 in child | parent 15, child 22 |
| INC-010 | abort before cache publication | old committed version visible |
| INC-011 | crash after durable publication | new version visible on recovery |
| INC-012 | stale epoch attempts publish | reject, no state mutation |
| INC-013 | cancel with shared immutable borrow | no dangling reference; eventual retirement |
| INC-014 | mutate through shared copy! view | compile-time rejection |
| INC-015 | untracked clock read in incremental function | reject or explicit nonincremental effect boundary |

For each committed step compare against independent full recomputation. Test unchanged subgraph reuse with instrumentation, not timing alone. Record compiler, target, exact head, guest artifact, actual runner steps, exit status and reclamation counters. Run single-threaded and multithreaded guest profiles where supported. Host-only oracle is not guest qualification. Missing compiler support remains NOT_IMPLEMENTED or NOT_EXECUTED as appropriate. Convert these vectors into repository-native positive/negative .atto fixtures after grammar alignment; no executable result is asserted.

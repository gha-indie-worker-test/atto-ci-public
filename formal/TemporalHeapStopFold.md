# Whole-inventory temporal heap STOP fold (HOST_ONLY)

Inductive aggregate scan over an arbitrary finite disjoint inventory of pinned and unpinned live slots, with preexisting retiring bytes preserved. At each step an authenticated remaining slot of positive extent is selected. Pinned payload remains charged; unpinned payload is refunded. A complete scan leaves zero live inventory and exactly the initial pinned bytes plus preexisting retiring bytes charged. This assumes stable inventory and atomic STOP; concrete traversal coverage, slot identity, machine-width arithmetic and synchronization are separate obligations.

Exact local Z3 execution of blob 2c2374ec24a78ba49dedd184d6820c55ba67c217: seven UNSAT safety/induction checks and five SAT witnesses (two defective refund rules, both step categories, large completed inventory). Run z3 -smt2 formal/TemporalHeapStopFold.smt2. No backend promotion or guest qualification.

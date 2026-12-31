# Bounded signal guest cases

Run `python3 tools/reactive_signals.py ../atto-spec` to materialize the
150 independent cases from the pinned specification and two demanded
overflow checks. Source is unchanged except for the specified edits.
These are inputs and expectations only. Loading them gives no pass verdict.

For each rejection require a diagnostic and no emitted code. For each
admitted case run fresh compiled code and compare the exact signed result.
Overflow must fail before a value is printed. Record backend, revision,
case ID and mode separately. A shared parser does not establish execution.
Keep static extraction distinct from a linked library or a dynamic graph.
A batch delays effects without rollback. A transaction has separate staging
and failure semantics. Scope support in this subset does not establish
allocator reclamation, suspended waits or actor isolation.

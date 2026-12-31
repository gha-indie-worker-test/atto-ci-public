# Task dispatcher rank
For an audited plan with at most 2048 steps, reset fuel 4096. Each continuing
unbudgeted transition increases PC strictly; each budgeted transition spends
one fuel. The integer rank (fuel-1)*2048 + (2048-PC) decreases on each
continuing transition and starts at most 8,388,608. Thus the number of
dispatched step visits in a turn is bounded by that number, assuming each
step completes. Four UNSAT obligations and four SAT controls. The seeded
mutation removes the forward-edge condition and must violate rank progress.
This is a local dispatcher bound, not a physical WCET or proof of completion
of synchronous callees, opaque iterator/critical scopes, host operations,
or arbitrary emitted instructions.

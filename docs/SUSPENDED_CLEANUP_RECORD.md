# Suspended cleanup record accounting

Independent serial abstract ledger: active record remains counted until the
handler finishes or fails, pending wake sequence cannot wrap, stale wake
denied, retirement requires all committed handlers successful. Ten UNSAT
obligations and five SAT nonvacuity/mutation witnesses. Capacity and sequence
limit symbolic. Caller authentication and trusted atomic transitions assumed.
No real handler PC, capture destruction, scheduler, weak-memory or compiler
refinement proof. The current Rust managed candidate does not yet implement
the external sequence authentication modeled here.

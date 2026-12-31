# Paired tenant/process ledger v5 (candidate)

Two distinct tenant budgets and a process-only reservation model the alias
case where tenant and process refer to the same budget. There are three
fixed one-shot receipts with positive signed-32-bit sizes and symbolic
nonnegative signed-64-bit budget limits. Atomic serialized transitions
reserve against both limits before any update; process-only receipts
charge and refund once. Physical scrub authorization is external to this
model. Ten safety queries are UNSAT; four controls SAT. Exact locally
executed Git blob: 6265d7fb2b4c5f4b3552bcd06fe2a761eb0f2b77.

The three-receipt model bounds the total possible charge to three times
INT32_MAX; it does not cover arbitrarily many reservations or machine
arithmetic under arbitrary ledger corruption. It assumes a single shared
linearization point rather than proving lock implementation or parallel
linearizability. Neither real allocator behavior nor any compiler/backend
execution is certified. Run the combined checker with Z3 on PATH.

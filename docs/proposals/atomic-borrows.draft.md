# Atomic borrowed views and explicit memory ordering

Status: draft, NOT_EXECUTED.

Inspired by C11 atomics and C++20 atomic_ref (https://en.cppreference.com/cpp/atomic/atomic_ref). Specify atomic access epochs, alignment, lifetime, no mixed atomic/non-atomic accesses, legal order combinations, lock-free capability distinction, no hidden blocking in realtime profiles. Isolated actors never share guest backing. Tests: message passing and store buffering litmus, invalid ordering diagnostics, unsupported width, lifetime rejection.

## Acceptance gates
- Reconcile existing spec and APIs; no duplicate mechanisms.
- Define target availability and negative diagnostics.
- Add independent reference tests and bounded formal models where applicable.
- Record actual compiler and guest evidence separately.

Tracking: https://github.com/atto-lang/atto-spec/issues/874

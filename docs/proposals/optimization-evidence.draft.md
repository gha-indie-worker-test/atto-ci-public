# Zero-cost abstraction and optimization evidence contracts

Status: draft, NOT_EXECUTED.

Inspired by C restrict, C++ static polymorphism, copy elision and expression templates. Derive alias facts from ownership rather than unchecked promises. Compare optimized and reference guest results; inspect allocation, copy and dispatch counts and target IR. PGO/LTO must preserve observable behavior. Require exact SHA, toolchain, target, flags and baseline. Distinguish measured results from universal guarantees.

## Acceptance gates
- Reconcile existing spec and APIs; no duplicate mechanisms.
- Define target availability and negative diagnostics.
- Add independent reference tests and bounded formal models where applicable.
- Record actual compiler and guest evidence separately.

Tracking: https://github.com/atto-lang/atto-platform-conformance/issues/2315

# Object representation, bit operations and stable ABI

Status: draft, NOT_EXECUTED.

C alignment, offsetof, flexible array members, unions and C++ bit_cast inspiration. Specify explicit representation profiles, endian conversion, padding initialization, checked size arithmetic, tagged unions by default, provenance-preserving views, and explicit FFI boundaries. Never equate volatile with atomic. Tests: layout oracle per ABI, overflow, invalid discriminants, padding leakage, misalignment.

## Acceptance gates
- Reconcile existing spec and APIs; no duplicate mechanisms.
- Define target availability and negative diagnostics.
- Add independent reference tests and bounded formal models where applicable.
- Record actual compiler and guest evidence separately.

Tracking: https://github.com/atto-lang/atto-spec/issues/873

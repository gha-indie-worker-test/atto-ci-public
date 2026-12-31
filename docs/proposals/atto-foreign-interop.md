# Foreign import parity and unsafe negative fixtures

Status: proposed; implementation and execution pending.

Require JVM and .NET native executable results for sqrt(144.0)=12.0, plus missing unsafe, wrong backend, ambiguous overload, closure escape, ownership escape and frozen artifact mismatch negative cases. No skipped or compile-only execution passes.

## Acceptance

- Add positive and negative automated tests for the contract above.
- Verify compatibility with existing grammar or package schema before adoption.
- Record actual execution evidence; do not count skipped tests.

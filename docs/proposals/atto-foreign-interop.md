# Foreign import and lexical unsafe semantics

Status: proposed; implementation and execution pending.

Imports declare types without executing foreign code. Calls, constructors and field/property access require lexical unsafe authorization; closures do not inherit authorization from their creation site. Type checking, actor ownership and permissions remain enforced. Safe wrappers require an audited contract; unsafe is not a sandbox. Reject unsupported backend imports. Define expression result and diagnostic categories.

## Acceptance

- Add positive and negative automated tests for the contract above.
- Verify compatibility with existing grammar or package schema before adoption.
- Record actual execution evidence; do not count skipped tests.

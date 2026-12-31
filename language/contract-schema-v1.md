# Contract schema v1 — draft

Companion to #579, #571–573. No compiler support claimed.

Use a versioned JSON interchange record with required schema_version, subject_id, source_digest, target_profile, effects, authority, guarantees, budgets and layout. Each analysis dimension is a tagged union: unknown, absent, or known(value). Unknown never satisfies a required obligation. Absent means no explicit declaration, not an empty inferred set. Known empty is explicit. Reject duplicate keys, unknown mandatory fields, invalid versions and negative or overflowing resource quantities. Use decimal strings for unsigned 64-bit quantities to avoid JavaScript precision loss. No authority tokens or secrets in metadata.

Evidence binds subject, predicate version, compiler/runtime/dependency digests, target, assumptions, checker and outcome. Distinguish static proof, runtime enforcement, bounded model, measurement and trusted assumption. Only evidence kinds allowed by a predicate may discharge it. Unknown and stale evidence fail required admission.

Canonical encoding and digest rules remain open; do not claim byte parity. Initial schema fixtures must cover missing fields, duplicate keys, unknown versus empty, overflow, stale receipts and unsupported versions. Implement independent validators before trusting backend exporters.
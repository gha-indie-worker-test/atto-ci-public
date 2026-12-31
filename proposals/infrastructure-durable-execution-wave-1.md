# Proposal: infrastructure and durable execution contracts

Status: exploratory, non-normative pending review.

- Stable actor identity is distinct from location and incarnation.
- Durable state commits declare durability scope and acknowledgement boundary; local SQLite commit alone does not imply remote durability.
- Object-store checkpoints carry schema version, integrity digest, generation and committed journal position. Publish manifests atomically or via conditional writes; restore only committed generations.
- Migration requires fencing old writers, transferring state and resuming under a new epoch. Partitioned stale writers must not commit.
- Delivery contracts distinguish at-most-once, at-least-once and deduplicated effects; no blanket exactly-once claim for external side effects.
- Hibernation releases runtime resources only after durable state and mailbox obligations are satisfied.
- Upgrades require schema compatibility or explicit migration; rollback is conditional on state compatibility.
- Ownership transfers to actors and TenantVMs must preserve affine/linear obligations and capability restrictions. Trusted actors need not belong to a TenantVM.
- All fnc, mtd and routine declarations preserve explicit execution/effect coloring; suspension, blocking and cancellation contracts remain visible.
- AOT execution and compiler-managed reclamation without tracing GC or interpreter dependency remain design constraints.
- Typed infrastructure resources declare dependencies, capabilities, desired state and transition obligations. Reconciliation is idempotent where promised and must expose non-idempotent effects.

Open questions: checkpoint consistency boundary, fencing authority, partition policy, journal compaction, cancellation-safe migration, provider-specific conditional writes and external effect protocols. Resolve before normative promotion.

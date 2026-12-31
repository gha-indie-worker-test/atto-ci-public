# Swift ownership and concurrency

Proposed, not ratified. Tracks #879; coordinate #866–869.

Noncopyable generic parameters propagate noncopyability structurally. Borrow/consume contracts survive specialization and FFI. Value semantics permit COW only with sound uniqueness and synchronization. Protocol composition and associated types resolve statically. Typed error sets participate in effect checking. Sendability distinguishes transfer and sharing; structured children drain before reclamation; suspension invalidates mutable actor-state assumptions unless protected. ABI resilience requires versioned layout contracts; embedded profiles prohibit unsupported facilities.

Qualification: positive and negative executable cases, stable diagnostics, target matrix, formal obligations and exact-head receipts. Preserve existing syntax until reviewed. NOT_EXECUTED.

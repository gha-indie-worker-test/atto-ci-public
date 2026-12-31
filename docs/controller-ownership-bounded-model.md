# Bounded controller ownership model (host-only)

The state graph explores fresh/building/live/retired, two definite-init fields, a writable or read-only owner, zero to two read loans or one writer, and at most one ownership transfer. It checks publication only after full initialization, cleanup of initialized fields, loan exclusivity, and retirement/move guards. It checks every reachable state and transition within this finite abstraction; it does not model arbitrary user destructors, exceptions beyond construction failure, concurrency, full alias graphs, or physical storage. No compiler refinement is proven.

Reference graph: 34 states, 48 accepted transitions, 360 rejected transitions. Five independently injected mutations violate model invariants: partial publication, readonly writer, aliasing writer, moving a borrowed owner, dropping a borrowed owner. The model function was executed in the tool's JavaScript runtime before commit; Node CI remains pending.

Rust main 31ac80cf1184ba89ba9432055ab3e8ca8f0d7989 explicitly rejects mutable out-of-line class receivers (tests/executable_class_mtd.rs) and retains a historical val mut rejection fixture (tests/fixtures/fail/40-val-mut.atto). Do not conflate these compatibility-profile rejections with ownership validation. Baseline compiler tests are separately proposed in atto-source.rs#918.

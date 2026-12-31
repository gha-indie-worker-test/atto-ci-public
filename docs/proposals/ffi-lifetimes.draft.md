# Foreign resource lifetime and stable plugin ABI contracts

Draft; NOT_EXECUTED.

Audit existing FFI and hot-loading contracts. Specify versioned ABI descriptors, opaque handles, ownership of foreign resources, allocator pairing, callback lifetime and quiescence before unload. Reject incompatible layouts and stale handles. Test old/new plugin compatibility, outstanding callbacks, failed initialization and exactly-once cleanup.

Acceptance: positive and negative guest fixtures, explicit unsupported profiles, bounded proof assumptions and exact-head execution evidence. No new syntax approved.

Tracking: https://github.com/atto-lang/atto-spec/issues/892

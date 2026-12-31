# Source-local nominal dispatch parity gate

Pinned merged revisions of Rust, the LLVM repository Rust-hosted Wasm frontend, JavaScript and Wasm host adapter. Exact Git fixture blob f491f51d4d10f2092437f70ffababcbdc0b399aa. Both compiler repositories emit an artifact; compare actual Wasm bytes, then execute both artifacts via the Wasm host adapter. JS emits ESM for the identical source. The script fails on missing sources, hash mismatch, failed execution or unequal artifacts. No skipped-as-passed lane. Run `bash scripts/verify-nominal-local-dispatch-v1.sh`.

This is opt-in local dispatch, not native LLVM AOT, generic typed IR, a scheduler, cross-module authentication, or production supervisor communication. The two Rust compiler copies are not independent compiler implementations. Java's separate nominal enum actor guest profile is not this ABI. Pin refresh requires requalification.

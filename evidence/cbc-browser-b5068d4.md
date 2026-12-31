# Browser compiler publication regression

The atto-playground public/atto_compiler.receipt.json identifies source
b5068d4dbbebbf2cf1f341a7c5bc72ae38298205 of atto-source.rs and compiler ABI 2.
The tested 309866 bytes matched SHA-256
bbcdc983a8b855f43b0866a44745e6a8f52082b90f7129d084fb3f7c07c4f222.
This identifies one vendored artifact. Current Rust main and a deployed site
have not been executed here.

Run from the conformance root using Node 24 and the matching artifact.

    ATTO_BROWSER_COMPILER=/absolute/path/to/atto_compiler.wasm node tests/cbc-rust-browser-v1.mjs > actual.jsonl
    diff -u evidence/cbc-browser-b5068d4.jsonl actual.jsonl

The first command exits 1 on this build. Two of 18 matched. The initialized
final rebind produced E_IMMUTABLE without an artifact. The initialized counter
returned 42. Fifteen reported E_UNSUPPORTED. The remaining negative control,
inline_method_before_publication, emitted a guest and returned 42 instead of
rejecting self.peek() with E_OWNERSHIP. This demonstrates premature dispatch,
not an observed data leak. No static protocol or proposed grammar cases ran.

Use the same command on a rebuilt compiler. Require the completed counter to
return 42 and the early dispatch to reject with E_OWNERSHIP and zero output
bytes. Keep other unsupported features visible. Do not change the fixture to
fit the binary. The runner only supports the pinned scalar guest cases and
fails if a guest actually calls an import.

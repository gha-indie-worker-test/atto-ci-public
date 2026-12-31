# Source frontend provenance

Source repository: `atto-lang/atto-source.cranelift` (authorized local Git checkout).
Pinned source commit: `b0d976b59130bf67a0b31d9e9eac13d220dba423`.
Pinned source tree: `cc27c5ebf36e93a3356ad74f5231405e71e36ac8`.

This source-only crate carries the checked nominal AST, type and ownership graph,
HTTP capability declarations, and validated source package graph resolver.
The LLVM backend has independent LLVM code generation and native runtime
lowering; this crate imports no Cranelift code generator, object writer, or JIT.

Changes from the pinned sources are limited to public visibility for the typed
frontend interface, extraction of the required lexer/source graph definitions,
removal of scalar backend-only linkage entry points, and provision of
`parse_file(&Path)` using the original bounded/no-follow reader and full
source Unicode control admission. Compiler-owned library source bytes are
verified against the pinned frontend and embedded from the canonical root
standard library tracked in `vendor/atto-stdlib/lock.json`.

| Upstream path | Git blob |
| --- | --- |
| `src/frontend/nominal.rs` | `197862b129279764689cb4cfc052dea15a750f60` |
| `src/frontend/nominal_borrow_audit.rs` | `71dc949d3653177cde0bbc374d1c469d4d4dd64a` |
| `src/frontend/nominal_http.rs` | `21aa61481601808b2fc8264a9f29e2bd4c0dff21` |
| `src/frontend/nominal_nio.rs` | `ca7f0fac71c3ddc9318b079e11536dd4a342bb47` |
| `src/frontend/nominal_cli.rs` | `26891da01cf9ae642627e17dd578fe48822375e4` |
| `src/frontend/nominal_actor.rs` | `aa86c72be9801423606ca8cc4551467b52ec49ea` |
| `src/frontend/nominal_enum.rs` | `fecc81f30f93a99b779203bbd3d94e71ed846247` |
| `src/frontend/nominal_mail.rs` | `75fa634f3984c6a0a8bc62019712a109141dde0e` |
| `src/frontend/nominal_targets.rs` | `e9b056f66a6d251dc73eabb1b4311b616dbdb7bd` |
| `src/frontend/nominal_stream.rs` | `0d6b2fc6edb149fc8d31e1e268cbd619207e8596` |
| `src/frontend/nominal_purity.rs` | `6e050106db3a3036df7c7f7245aad451d7c513c0` |
| `src/frontend.rs` | `a08ee9c9bb3977d14a03373148d713f57c95c070` |
| `src/quoted_source.rs` | `b98689d7cf5e4a7c55c3cb65b7fe98642640bbbe` |
| `src/functional_pipelines_core.rs` | `d259e9b5d8228b1f3b2648a0f519a8300770be46` |
| `src/module_link.rs` | `0c6408912e1818b422cd8aa1c895cf5b55a41e83` |
| `src/main.rs` | `db3110af3f1010e89cb9f56bdb1ed5708bb323a1` |
| `stdlib/core/budget_growth_v2.atto` | `c42b30cbd7c417a27d9aa95941c9a27e3a7e1a87` |
| `stdlib/core/html_text_width_v1.atto` | `9ca030338f9d1010929fddab60a0c927a11c7784` |
| `stdlib/core/utf8_width_v1.atto` | `32d92d04bc6b59f690e1852cfb8a58c9c8003472` |
| `stdlib/alloc/string.atto` | `e901c2ed5e21a5b0a3a0b591df3c2cf2a78b1acc` |
| `stdlib/std/json_text_object.atto` | `8d44442fe553e7145f3dcdcf3a8d688992c017e2` |

The allocation String source matches atto-common-source `5848329e3954efc2d05f255d48926325b22fe1a2`, SHA-256 `d195cf2965d8170206b0aa400a6a50fbc53d1dd9e4da16c8739f432aab9dae47`.

The JSON text object source matches atto-common-source `ded0f1559747f270e3360617d417d40b7798b499`, SHA-256 `9af2e99122c6957aa5b183d54df68c852b1c01e55ad1437043219e2480d2e780`.
It is newer than the copy at the pinned frontend commit, whose blob is listed above.
The refresh command below therefore needs a frontend commit that carries the same source.

After synchronizing the root shared-library lock, reproducibly refresh using an authorized local source checkout:

    python3 tools/sync_from_cranelift.py /path/to/atto-source.cranelift b0d976b59130bf67a0b31d9e9eac13d220dba423 . --alloc-string-source 5848329e3954efc2d05f255d48926325b22fe1a2 --json-text-source fe680e4707acaea61ef9e2a6c487c55782dda3b1

Use the standalone Cargo manifest for graph and linker tests. This check does not assert that a backend emitted or executed native code.

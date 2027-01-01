# Source frontend provenance

Source repository: `atto-lang/atto-source.cranelift` (authorized local Git checkout).
Pinned source commit: `d8c5d85e4cdae9e87dda937c8a7b57939ddb857a`.
Pinned source tree: `b5ecf5f24517ce1a66acbabb00e34f649119c5b3`.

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
| `src/frontend/nominal.rs` | `7abb51d301077f0f4a50d7cc80a5aa19cd9c7e0b` |
| `src/frontend/nominal_borrow_audit.rs` | `71dc949d3653177cde0bbc374d1c469d4d4dd64a` |
| `src/frontend/nominal_http.rs` | `0715d136f575f9c65f246efaf9ed21cdb0c99166` |
| `src/frontend/nominal_nio.rs` | `ca7f0fac71c3ddc9318b079e11536dd4a342bb47` |
| `src/frontend/nominal_cli.rs` | `26891da01cf9ae642627e17dd578fe48822375e4` |
| `src/frontend/nominal_actor.rs` | `5643f6009900d8926888ba6fb46982ed13d195de` |
| `src/frontend/nominal_generics.rs` | `0936eaa6ebcb6eb8dc182e5a4811aea649801938` |
| `src/frontend/nominal_mail.rs` | `afdff7ed0903fdee92e73dc8edbd656f7f685ff1` |
| `src/frontend/nominal_migration.rs` | `4ccaf75368bf144c14a0af37e10ed2c9948f04d5` |
| `src/frontend/nominal_migration_test.rs` | `ba56fa8a7bbbcdacad5f8d9332a10165b0f6f1ad` |
| `src/frontend/nominal_enum.rs` | `19aab86a57847dbe8e03e5b0d4acb79f339f8287` |
| `src/frontend/nominal_targets.rs` | `81b10bb9aa7f107b21f81d9c9f4f4e04992df1e8` |
| `src/frontend/nominal_stream.rs` | `0d6b2fc6edb149fc8d31e1e268cbd619207e8596` |
| `src/frontend/nominal_purity.rs` | `8abca138cf2f73a88044983f42298f309c1b89e0` |
| `src/frontend.rs` | `363ca95cca98e7d14fd1543af3740acdf5b37e68` |
| `src/quoted_source.rs` | `b98689d7cf5e4a7c55c3cb65b7fe98642640bbbe` |
| `src/functional_pipelines_core.rs` | `2ff9a1d5146a2f693b205d667c236555ef89c423` |
| `src/module_link.rs` | `17fd38cf9bb8342b859d83acb4f6ad360ccd16e3` |
| `src/module_names.rs` | `2ba4cbd7e8b97710edb6333484d2cd9b1a9af0d0` |
| `src/main.rs` | `0479085f08990d03b89c49f8dbadb8d7b98465d8` |
| `stdlib/core/budget_growth_v2.atto` | `c42b30cbd7c417a27d9aa95941c9a27e3a7e1a87` |
| `stdlib/core/html_text_width_v1.atto` | `9ca030338f9d1010929fddab60a0c927a11c7784` |
| `stdlib/core/utf8_width_v1.atto` | `32d92d04bc6b59f690e1852cfb8a58c9c8003472` |
| `stdlib/alloc/string.atto` | `e901c2ed5e21a5b0a3a0b591df3c2cf2a78b1acc` |
| `stdlib/std/json_text_object.atto` | `099efad36e53995887f1a1d95acc2e900b4351c5` |

The allocation String source matches atto-common-source `5eea9d7378d4d8d05a06d4413060a72c02e872f4`, SHA-256 `d195cf2965d8170206b0aa400a6a50fbc53d1dd9e4da16c8739f432aab9dae47`.

The JSON text object source matches atto-common-source `5eea9d7378d4d8d05a06d4413060a72c02e872f4`, SHA-256 `e7a64d0e2f6acce55df7e35a19a569ee7711e408a0811e5b89517e6d381f5fee`.

After synchronizing the root shared-library lock, reproducibly refresh using an authorized local source checkout:

    python3 tools/sync_from_cranelift.py /path/to/atto-source.cranelift d8c5d85e4cdae9e87dda937c8a7b57939ddb857a . --alloc-string-source 5eea9d7378d4d8d05a06d4413060a72c02e872f4 --json-text-source 5eea9d7378d4d8d05a06d4413060a72c02e872f4

Use the standalone Cargo manifest for graph and linker tests. This check does not assert that a backend emitted or executed native code.

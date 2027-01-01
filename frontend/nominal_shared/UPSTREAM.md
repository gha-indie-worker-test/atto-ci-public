# Source frontend provenance

Source repository: `atto-lang/atto-source.cranelift` (authorized local Git checkout).
Pinned source commit: `6219cc61283484b32694b1d9e5df86846df4127a`.
Pinned source tree: `c116db8471d7934cd4e02ed9ba0f77bfe0db9654`.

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
| `src/frontend/nominal.rs` | `e6d238fb0d51ac527c097f70cc989b33039b2aff` |
| `src/frontend/nominal_borrow_audit.rs` | `71dc949d3653177cde0bbc374d1c469d4d4dd64a` |
| `src/frontend/nominal_http.rs` | `88b50f3581cbe6b8d713d41c87d560de0c82d55c` |
| `src/frontend/nominal_nio.rs` | `ca7f0fac71c3ddc9318b079e11536dd4a342bb47` |
| `src/frontend/nominal_cli.rs` | `0b408ec6e94c725ffc861a83a340701a3d8c8ded` |
| `src/frontend/nominal_actor.rs` | `f0ebc53b7d8716fdc37c4451f102d48a913bc9a5` |
| `src/frontend/nominal_generics.rs` | `3a2e12c437fc7cb975d2071e2b475336db8d97f8` |
| `src/frontend/nominal_mail.rs` | `6c7a6cede9da4de2896fe49eb55a50d403df3ff6` |
| `src/frontend/nominal_migration.rs` | `d190a55c9bfcebf8509df824d5eec92e6f3b93f0` |
| `src/frontend/nominal_migration_test.rs` | `0b8ceace31c63ab1f14284f1552c8b0ce9e557b1` |
| `src/frontend/nominal_enum.rs` | `06395dcdca8c27bba9662eed83b021cabccf1cd8` |
| `src/frontend/nominal_targets.rs` | `e982a5c526a10d7a1d8448b4ba56608ec21281eb` |
| `src/frontend/nominal_stream.rs` | `0d6b2fc6edb149fc8d31e1e268cbd619207e8596` |
| `src/frontend/nominal_coverage.rs` | `41e4334adf85a3785b82c4ed2e24362f757b4d18` |
| `src/frontend/nominal_inverted.rs` | `58cb2ca9ae44cb44858be1c73923e11a785ba025` |
| `src/frontend/nominal_columns.rs` | `bda327d7bfb92eefb14315009dc67a854caa1977` |
| `src/frontend/nominal_function.rs` | `fb4e2016fe8fc6ec2a8cc73a18d2dd0c73d03e60` |
| `src/frontend/nominal_held.rs` | `4e3854801c10e2d7ebb2d0ba50709f9cae55bc5a` |
| `src/frontend/nominal_purity.rs` | `fe9d093785399190981b1b9c581cf281d365ac44` |
| `src/frontend.rs` | `2f768bcb05b620face5fe096f8a702341af5c52d` |
| `src/quoted_source.rs` | `b98689d7cf5e4a7c55c3cb65b7fe98642640bbbe` |
| `src/functional_pipelines_core.rs` | `caff82a921c5c764adb465e0a1642af627495d16` |
| `src/module_link.rs` | `c4c75f5247bd9cda9bfed60f1456111f821bb976` |
| `src/module_names.rs` | `802ac0bf8b9838d4040684ccaa7851c5f41076cc` |
| `src/main.rs` | `bf6177806273ffa02761013728df0af149842f72` |
| `stdlib/core/budget_growth_v2.atto` | `c42b30cbd7c417a27d9aa95941c9a27e3a7e1a87` |
| `stdlib/core/html_text_width_v1.atto` | `9ca030338f9d1010929fddab60a0c927a11c7784` |
| `stdlib/core/utf8_width_v1.atto` | `32d92d04bc6b59f690e1852cfb8a58c9c8003472` |
| `stdlib/alloc/string.atto` | `e901c2ed5e21a5b0a3a0b591df3c2cf2a78b1acc` |
| `stdlib/std/json_text_object.atto` | `099efad36e53995887f1a1d95acc2e900b4351c5` |

The allocation String source matches atto-common-source `5eea9d7378d4d8d05a06d4413060a72c02e872f4`, SHA-256 `d195cf2965d8170206b0aa400a6a50fbc53d1dd9e4da16c8739f432aab9dae47`.

The JSON text object source matches atto-common-source `5eea9d7378d4d8d05a06d4413060a72c02e872f4`, SHA-256 `e7a64d0e2f6acce55df7e35a19a569ee7711e408a0811e5b89517e6d381f5fee`.

After synchronizing the root shared-library lock, reproducibly refresh using an authorized local source checkout:

    python3 tools/sync_from_cranelift.py /path/to/atto-source.cranelift 6219cc61283484b32694b1d9e5df86846df4127a . --alloc-string-source 5eea9d7378d4d8d05a06d4413060a72c02e872f4 --json-text-source 5eea9d7378d4d8d05a06d4413060a72c02e872f4

Use the standalone Cargo manifest for graph and linker tests. This check does not assert that a backend emitted or executed native code.

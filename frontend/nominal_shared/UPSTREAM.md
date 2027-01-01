# Source frontend provenance

Source repository: `atto-lang/atto-source.cranelift` (authorized local Git checkout).
Pinned source commit: `763019da035c3e3bff47d46101d87c8f723de39e`.
Pinned source tree: `94f6632272d747184bfa14ab37be93c615407550`.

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
| `src/frontend/nominal.rs` | `2c7429b50407c8ac646eda06503b67dee1b25e38` |
| `src/frontend/nominal_borrow_audit.rs` | `71dc949d3653177cde0bbc374d1c469d4d4dd64a` |
| `src/frontend/nominal_http.rs` | `08de86ef0c95131cacea37131177bbb1e9622d0b` |
| `src/frontend/nominal_nio.rs` | `ca7f0fac71c3ddc9318b079e11536dd4a342bb47` |
| `src/frontend/nominal_cli.rs` | `26891da01cf9ae642627e17dd578fe48822375e4` |
| `src/frontend/nominal_actor.rs` | `0de1e40123616ae72169bbaf7f57e9f38fb97687` |
| `src/frontend/nominal_generics.rs` | `141c28d7a1ced252af6a0865e58b2a7a3c6724c8` |
| `src/frontend/nominal_mail.rs` | `afdff7ed0903fdee92e73dc8edbd656f7f685ff1` |
| `src/frontend/nominal_migration.rs` | `79f9464930aecfd89b7557082576db3d76e8cccc` |
| `src/frontend/nominal_migration_test.rs` | `ba56fa8a7bbbcdacad5f8d9332a10165b0f6f1ad` |
| `src/frontend/nominal_enum.rs` | `91602016d27bea1007358e42f5b4750f1a4c6489` |
| `src/frontend/nominal_targets.rs` | `81b10bb9aa7f107b21f81d9c9f4f4e04992df1e8` |
| `src/frontend/nominal_stream.rs` | `0d6b2fc6edb149fc8d31e1e268cbd619207e8596` |
| `src/frontend/nominal_coverage.rs` | `44d54a8fde3ae5de3767527b73e4fc6036cb1c85` |
| `src/frontend/nominal_purity.rs` | `6a223ffa6e29a3b609740f0d921f57952203d362` |
| `src/frontend.rs` | `2f768bcb05b620face5fe096f8a702341af5c52d` |
| `src/quoted_source.rs` | `b98689d7cf5e4a7c55c3cb65b7fe98642640bbbe` |
| `src/functional_pipelines_core.rs` | `caff82a921c5c764adb465e0a1642af627495d16` |
| `src/module_link.rs` | `c4c75f5247bd9cda9bfed60f1456111f821bb976` |
| `src/module_names.rs` | `802ac0bf8b9838d4040684ccaa7851c5f41076cc` |
| `src/main.rs` | `e47ad074110ac73e74eb4ed30bb834cc675dd5b5` |
| `stdlib/core/budget_growth_v2.atto` | `c42b30cbd7c417a27d9aa95941c9a27e3a7e1a87` |
| `stdlib/core/html_text_width_v1.atto` | `9ca030338f9d1010929fddab60a0c927a11c7784` |
| `stdlib/core/utf8_width_v1.atto` | `32d92d04bc6b59f690e1852cfb8a58c9c8003472` |
| `stdlib/alloc/string.atto` | `e901c2ed5e21a5b0a3a0b591df3c2cf2a78b1acc` |
| `stdlib/std/json_text_object.atto` | `099efad36e53995887f1a1d95acc2e900b4351c5` |

The allocation String source matches atto-common-source `5eea9d7378d4d8d05a06d4413060a72c02e872f4`, SHA-256 `d195cf2965d8170206b0aa400a6a50fbc53d1dd9e4da16c8739f432aab9dae47`.

The JSON text object source matches atto-common-source `5eea9d7378d4d8d05a06d4413060a72c02e872f4`, SHA-256 `e7a64d0e2f6acce55df7e35a19a569ee7711e408a0811e5b89517e6d381f5fee`.

After synchronizing the root shared-library lock, reproducibly refresh using an authorized local source checkout:

    python3 tools/sync_from_cranelift.py /path/to/atto-source.cranelift 763019da035c3e3bff47d46101d87c8f723de39e . --alloc-string-source 5eea9d7378d4d8d05a06d4413060a72c02e872f4 --json-text-source 5eea9d7378d4d8d05a06d4413060a72c02e872f4

Use the standalone Cargo manifest for graph and linker tests. This check does not assert that a backend emitted or executed native code.

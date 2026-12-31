# Source frontend provenance

Source repository: `atto-lang/atto-source.cranelift` (authorized local Git checkout).
Pinned source commit: `ab993042752782fc1a1b7e30043570fdfa03fad5`.
Pinned source tree: `58e7fb55f3392c568dcf2441d593c773da6e64ac`.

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
| `src/frontend/nominal.rs` | `c24f7b1114bbe28694645cad7b9958d4611efe8b` |
| `src/frontend/nominal_borrow_audit.rs` | `71dc949d3653177cde0bbc374d1c469d4d4dd64a` |
| `src/frontend/nominal_http.rs` | `0715d136f575f9c65f246efaf9ed21cdb0c99166` |
| `src/frontend/nominal_nio.rs` | `ca7f0fac71c3ddc9318b079e11536dd4a342bb47` |
| `src/frontend/nominal_cli.rs` | `26891da01cf9ae642627e17dd578fe48822375e4` |
| `src/frontend/nominal_actor.rs` | `efd0310f7cd97680572c1c3a4bdee2d5e96457a2` |
| `src/frontend/nominal_generics.rs` | `5511205090d587332cdce25f90b7daa2161bcef5` |
| `src/frontend/nominal_mail.rs` | `576eae135791f4092b89be38e20b1be9c586253e` |
| `src/frontend/nominal_enum.rs` | `716f95303943e378f98c13c60ef033ae1a1ebc0d` |
| `src/frontend/nominal_targets.rs` | `81b10bb9aa7f107b21f81d9c9f4f4e04992df1e8` |
| `src/frontend/nominal_stream.rs` | `0d6b2fc6edb149fc8d31e1e268cbd619207e8596` |
| `src/frontend/nominal_purity.rs` | `49d352aa25b62b023233317b55ed0c177a5252a5` |
| `src/frontend.rs` | `d4fe180a08f9db740420e7dcaa71b2744d257ae0` |
| `src/quoted_source.rs` | `b98689d7cf5e4a7c55c3cb65b7fe98642640bbbe` |
| `src/functional_pipelines_core.rs` | `d80e33f9da1c46cbf4eb1dae482ded4c8500de1c` |
| `src/module_link.rs` | `17fd38cf9bb8342b859d83acb4f6ad360ccd16e3` |
| `src/module_names.rs` | `8ba2c1c123eb990493d5c153d2ef83030de3c63c` |
| `src/main.rs` | `8b1e71367f8c361c0d7496f19382d675ad873da1` |
| `stdlib/core/budget_growth_v2.atto` | `c42b30cbd7c417a27d9aa95941c9a27e3a7e1a87` |
| `stdlib/core/html_text_width_v1.atto` | `9ca030338f9d1010929fddab60a0c927a11c7784` |
| `stdlib/core/utf8_width_v1.atto` | `32d92d04bc6b59f690e1852cfb8a58c9c8003472` |
| `stdlib/alloc/string.atto` | `e901c2ed5e21a5b0a3a0b591df3c2cf2a78b1acc` |
| `stdlib/std/json_text_object.atto` | `9f3a880a6f019bf52c96bd995a675db6fdc5556e` |

The allocation String source matches atto-common-source `5848329e3954efc2d05f255d48926325b22fe1a2`, SHA-256 `d195cf2965d8170206b0aa400a6a50fbc53d1dd9e4da16c8739f432aab9dae47`.

The JSON text object source matches atto-common-source `fe680e4707acaea61ef9e2a6c487c55782dda3b1`, SHA-256 `9af2e99122c6957aa5b183d54df68c852b1c01e55ad1437043219e2480d2e780`.

After synchronizing the root shared-library lock, reproducibly refresh using an authorized local source checkout:

    python3 tools/sync_from_cranelift.py /path/to/atto-source.cranelift ab993042752782fc1a1b7e30043570fdfa03fad5 . --alloc-string-source 5848329e3954efc2d05f255d48926325b22fe1a2 --json-text-source fe680e4707acaea61ef9e2a6c487c55782dda3b1

Use the standalone Cargo manifest for graph and linker tests. This check does not assert that a backend emitted or executed native code.

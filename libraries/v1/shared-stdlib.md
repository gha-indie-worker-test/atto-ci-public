# Shared standard library rollout evidence

The local runs below used a macOS arm64 host. The JVM cases executed through
GraalVM 25.0.4. The LLVM cases compiled and linked against LLVM 20.1.8 and
Apple Clang, then ran the native guest. The Rust compiler used Rust 1.99.1
and executed the emitted Wasm in Node 24. The .NET compiler used SDK
10.0.405 and executed the emitted CIL on CoreCLR. The host checked the shared source
against the upstream Git objects before running the guest corpus. The results
include expected compiler diagnostics for the negative cases.

## Comparison pilot

The upstream [comparison source](https://github.com/atto-lang/atto-common-source/blob/ed0843e53922c4d7e46b52f2045d69b29e196516/stdlib/core/cmp.atto)
is Git commit `ed0843e53922c4d7e46b52f2045d69b29e196516`, tree
`5ca436ea32b2cccfad5801903dbec78d463d847c`, SHA-256
`b77cdfd25db31dd697a3961093c9767b8c64645b7089b1f2c99e63669970d379`.
Java and LLVM compile the same scalar comparison declarations with their
existing backend-specific extensions. Rust compiles the entire shared file.

| Target and execution | Compiler commit | Compiler tree | Corpus |
| --- | --- | --- | --- |
| JVM | `3544089c933f7a93a27d695a52f6affc1cf2358b` | `88999590d32e96c68929077b3f75edabe1bb7faa` | 18/18 |
| LLVM native | `ad196749550a0efb9771fb0cc702116fd6e7cecd` | `4349075d29d6cb780700ff7d390f94c337a52267` | 26/26 |
| Rust-generated Wasm | `4bc6ed01044682589f69cc4075f767fb7673c339` | `84f6600976a0850ee4a1e18e3289a5023f3ce4d7` | 17/17 |
| .NET CIL | `fe95162a62bb31d48d2ddf09a29c7f5e0bbfff11` | `a295653588ab7dc7fd5eddf59239791c3b74b9c2` | 4 executed, 7 rejected, 7 explicitly unsupported |

Review: [specification](https://github.com/atto-lang/atto-spec/pull/626),
[shared catalog](https://github.com/atto-lang/atto-common-source/pull/330),
[Java](https://github.com/atto-lang/atto-source.java/pull/3510),
[LLVM](https://github.com/atto-lang/atto-source.llvm/pull/2056), and
[Rust](https://github.com/atto-lang/atto-source.rs/pull/1819), and
[.NET](https://github.com/atto-lang/atto-source.net/pull/993).

The .NET run exercised the existing comparison exports through the normal
compiler registry and CIL runner. The full suite reported 129 checks and
zero failures with `TMPDIR=/tmp` for macOS domain-socket path length.

## Core, alloc and std expansion

The [shared source](https://github.com/atto-lang/atto-common-source/tree/1fc6ececd738482e89a21f5dcda261dff7cd6fac/stdlib)
is Git commit `1fc6ececd738482e89a21f5dcda261dff7cd6fac`, tree
`c3087d8a13a130086fb0f7f11e0485dce50d93db`.

| Target | Compiler commit | Compiler tree | Corpus and source digests |
| --- | --- | --- | --- |
| JVM | `dd326112452ef7acb49673da4459d4f36325aa14` | `030cd6b612d195f00f5422b245c0c51949bcb915` | 19/19, [lock](https://github.com/atto-lang/atto-source.java/blob/dd326112452ef7acb49673da4459d4f36325aa14/vendor/atto-stdlib/lock.json) |
| LLVM native | `4baa6d21ef9f7b4ce637496edc5eb3367f10fa58` | `8ac7822f0d33560707f3f36244537e014cbb3da8` | 27/27, [lock](https://github.com/atto-lang/atto-source.llvm/blob/4baa6d21ef9f7b4ce637496edc5eb3367f10fa58/vendor/atto-stdlib/lock.json) |
| Rust-generated Wasm | `7cd829fa3126b86fb09cca7a5f5434a37130f79f` | `5d4398f7b40879e06f5475f6c5b83e4cc7f7a2f3` | 18/18, [lock](https://github.com/atto-lang/atto-source.rs/blob/7cd829fa3126b86fb09cca7a5f5434a37130f79f/vendor/atto-stdlib/lock.json) |

LLVM keeps local `core/option`, `core/result` and `alloc/arena` source
because its native pattern lowering rejects the nominal patterns in the shared
versions. Java selects local path variants that retain existing behavior for
empty operands. The path guests exercise both target selectors. They ran on
macOS arm64. The alignment guest exercises valid and overflowing signed-64-bit
requests and nonpositive alignment in all three compilers.

The JVM run used the repository's CLI guest runner because Maven test
compilation on the pilot base fails in `ToolManifestV1Test`. This record
tracks local guest runs on the listed branches. Integration and hosted CI
status belong to the associated pull requests.

After switching to the canonical committed-source audit, the expanded compiler
heads passed the following focused runs.

| Target | Compiler commit | Compiler tree | Local run |
| --- | --- | --- | --- |
| JVM | `9796f00eba5ccd06c1483b746993166e1776557f` | `840c2da4d973269b15be8334df1f4213c6df4be7` | 3 packaged CLI guests returned 42 |
| LLVM native | `dc91b37f37e1485f567f763773aa78d925afd0b4` | `f63137e881fd95fc64dbefee9f3134765182c4a5` | 27/27 guest or rejection cases |
| Rust-generated Wasm | `eed7b830c7d9a022369bd6cf60f0c12e0fe7844a` | `84609fd201b2039afea9c236bbe5496f6ee7a1b8` | 18/18 guest or rejection cases with Rust 1.85.1 |

## LLVM-emitted Wasm comparison

The expansion LLVM compiler emitted `wasm32-unknown-unknown` IR from the
shared `core_cmp.atto` guest with `--library-profile=core`. LLVM Clang
20.1.8 linked it with `-nostdlib`. The isolated runner in
[atto-runtime.wasm at 7b25960](https://github.com/atto-lang/atto-runtime.wasm/tree/7b25960fd2897a94eb45933df5b3459c66478498)
observed result 42, zero imports, and zero host capabilities.

| Input or output | SHA-256 |
| --- | --- |
| LLVM compiler executable | `ac5947f384b7d4265a2cd2fb2da15eaab111ddd2e08f361db0653f9e7ddecaa4` |
| Comparison guest source | `b384433868ebf6502fa37385bd09fc7d654ee8b542226ac6ef86ddc4b3da9fdd` |
| Emitted Wasm | `2623df7cd761b681e23803ee27ec60b8ab1e50a9941ed6482bbbc16b581f7fea` |

The ordinary `atto-runtime.wasm` publication bridge rejects the comparison
fixture with `source imports require verified complete Wasm module graph`.
The execution above covers the LLVM backend's Wasm target and isolated
runner. Built-in import provenance through the publication bridge is pending.

## JavaScript and browser compiler

The JavaScript compiler's `--core-linked` path used the pinned comparison
source and emitted ESM that returned 42 in Node. On
`115db80f9fb4e9fb31befa3ca94e4a6f830f06bf` (tree
`6753fb6b1abf39d1305e78c7735bc2b24c171245`), 35 focused tests passed,
including alias resolution and rejection of caller-supplied comparison
source. See [JavaScript #1048](https://github.com/atto-lang/atto-source.js/pull/1048).

The [hosted comparison job](https://github.com/atto-lang/atto-source.js/actions/runs/48992322397/job/150689486503)
ran the static-link suite at `4228eba03097351b0685efb760dac4eb16275b42`
and tree `f5d44c3a9ff950891a4952d0b7a7f1f34d9bae10`.

The browser compiler built from Rust commit
`7cd829fa3126b86fb09cca7a5f5434a37130f79f` (tree
`5d4398f7b40879e06f5475f6c5b83e4cc7f7a2f3`) returned 42 on the same
fixture with zero imports. The test also checked reserved path and shadow
handling and observed that hosted output required a host binding. The
compiler binary hash was
`c07d5e6d67b3819bb40cd9cfb333d4c52cc4151a75c6955cf23cc228ef22b508`;
the guest hash was
`cbb28f0c6226cc9e6952da68939437f1c667ce026eaa26a7512f64d667c6171e`.
This ran the browser compiler's Wasm ABI under Node. See
[Wasm #938](https://github.com/atto-lang/atto-runtime.wasm/pull/938).

The [GitHub Actions browser ABI job](https://github.com/atto-lang/atto-runtime.wasm/actions/runs/48990697384/job/150684305924)
executed the same test at Wasm commit `0d155d4ce8d19b5500f848812ef85b534b30cbb3`
and tree `de4fe1eaaee7a9a1a35dd084e9f59c8e6d9f5d8e`. It verified the Rust
compiler tree and source lock, rebuilt with Rust 1.85.1, and returned 42 with zero
imports under Node 22. The compiler and guest hashes matched the local run.
The [rerun after the audit workflow change](https://github.com/atto-lang/atto-runtime.wasm/actions/runs/48991907941/job/150688177855)
returned the same result and hashes at `2d770dd9ec12d2600b2a54e7c20a3d09ee0be4e4`
and tree `71efe3d779cb93e2599d32945fa28fbc77d9f320`.

## .NET hosted source wrapper

The .NET compiler preserves the `stream_watermarks` named import by enclosing
the shared file-scope functions in that module. Its unchanged layered guest
calls the compiled functions through the ordinary CIL registry. At
`ffadb57ac1a9018531190f2b70dac8861dc37bc8` and tree
`cd969ebcd9f14bb4195f55ec9e7672d6442c6acd`, 129 self-tests passed, including
four executed library guests and seven expected rejections. Seven existing
unsupported cases remained explicit.

| Source | SHA-256 |
| --- | --- |
| Upstream `stream_watermarks.atto` | `8814fd504c414006570ae06b4059b777c84ef02882f6175978bb472a2bf1e6f6` |
| Embedded named module | `e68572c4e9af518416894bcdae6cad20bed7f9d464793f84be795e8901f60eae` |

See the [.NET draft](https://github.com/atto-lang/atto-source.net/pull/993)
and the [committed-source audit and wrapper draft](https://github.com/atto-lang/atto-common-source/pull/332).

## Shared policy expansion

These local receipts use an upstream source pin reachable from common-source
main at `d01f0d18c96e534d2b1bc6c58adc48f1b057f7a8` and tree
`9138cfa41b360b03dcc69fb6fd796c8c8daae239`.

| Compiler draft | Commit | Tree | Execution |
| --- | --- | --- | --- |
| [Java #3599](https://github.com/atto-lang/atto-source.java/pull/3599) | `4e122f35965a8daca44492196d6ef81c663adf31` | `a7a453669134d81643aad8ca970be726b52726dd` | Packaged byte matches for allocator stats and logical scrub policy, four JVM guests returned 42, and three rejection controls passed. |
| [LLVM #2167](https://github.com/atto-lang/atto-source.llvm/pull/2167) | `a967bfa13478c73a014d0576372e30c30466afed` | `ed5231b199e21a477161a175e561a056b3eff8d1` | 29 native library guest or rejection cases. The new guest imported byte budget, arena lifecycle and hosted watermarks. |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `cdf047e7885182fe79142801fc9e53d79cc3ef30` | `4cbc097b9b177c9b03f7d0b8fb8a71bd1ee0601f` | 19 library guest or rejection cases. A separate scalar arena program exercised 56 assertions and 352 differential cases. |
| [.NET #1044](https://github.com/atto-lang/atto-source.net/pull/1044) | `88d203375d2c83127c52ca75362b293f479ee50b` | `6777330890b3e9385b5fd947f86af691b56170f9` | 131 local tests including the compiled CIL byte-budget guest. |

LLVM and .NET import the same byte-budget declarations with a generated named
module. Rust imports the shared atomic ordering validation functions. Its arena
program compiles the shared file-scope policy directly. None of these scalar
guests exercises physical arena retirement or atomic storage.

## Default-branch inventory

The 2026-12-12 snapshot inspected 14 default-branch Git trees and found no
tracked `vendor/atto-stdlib/lock.json` at those heads. The public snapshots below
use the same path-based inventory as the audit and count regular tracked files.
Some files are source candidates. Compiler registration, target capabilities
and guest execution are established by their own evidence.

| Public backend and commit | Git tree | `.atto` files in core / alloc / std | Legacy `.ores` files |
| --- | --- | --- | ---: |
| [java](https://github.com/atto-lang/atto-source.java/tree/b9bcec1a450bc28f377b935b7d848835927ff8c1) | `3d081e3448b0ec0f5dd03be374d6dbb130a26700` | 21 / 28 / 69 | 6 |
| [llvm](https://github.com/atto-lang/atto-source.llvm/tree/3145d0146c0ea441d747742082737eff1556042e) | `0e40441ae78b73e40bf00686327e06601f50d8c7` | 29 / 29 / 46 | 1 |
| [rs](https://github.com/atto-lang/atto-source.rs/tree/b66761aa5fa12b1b2fd11194641a936b194d1b4c) | `48ae8d2b22184e41fb709955f6ce860524aa789d` | 24 / 11 / 29 | 0 |
| [cranelift](https://github.com/atto-lang/atto-source.cranelift/tree/98cec193af13757bdd8522d488104cc9bb92f433) | `82aa4ebd918230628c162fff83f20934c336d4c4` | 20 / 7 / 27 | 0 |
| [net](https://github.com/atto-lang/atto-source.net/tree/6e94e3e7362690913ed48d18d2cc5bfccc761f07) | `3cf821dc2020bd3314d59ae4017c509fb2d4244e` | 27 / 10 / 36 | 4 |
| [js](https://github.com/atto-lang/atto-source.js/tree/10f7f4fcbd741247c7d59143aea738829195e461) | `d74764fe30e264055064d61c48e78d1c56ee1a75` | 23 / 8 / 25 | 0 |
| [wasm](https://github.com/atto-lang/atto-runtime.wasm/tree/093fe901b9643d7e68be97167c3c3844b93909f2) | `359642baf6968be1eba3fc1e4260c529404e3495` | 20 / 8 / 37 | 0 |
| [forge](https://github.com/atto-lang/atto-source.forge/tree/97af4041a9b5b52725cbd3bf5b75f2d68aa7b7ed) | `0ab56614020d77190023aa7f767d55fbc5c4e974` | 20 / 8 / 31 | 0 |
| [hdl](https://github.com/atto-lang/atto-source.hdl/tree/a6b2d268346af2b441f39ef6ff759ec6e1192280) | `f923bb935464dadd3b8767a4984c9af70ef2422d` | 21 / 5 / 22 | 0 |
| [realtime](https://github.com/atto-lang/atto-source.realtime/tree/2aa12750627d2d1008596706939468f4a2f38a33) | `f38e9cdde52e37f04677d3abf0f031722e7d0cf2` | 8 / 1 / 4 | 0 |
| [atto](https://github.com/atto-lang/atto-source.atto/tree/8b8c952070051761700b45ab85eae0a658c3c725) | `add03ba3e81d231cbc779e45066908bc96efdce3` | 8 / 1 / 4 | 0 |

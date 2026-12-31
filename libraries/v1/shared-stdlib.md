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

## Shared borrow, file-text and allocation policies

| Source adoption | Compiler commit | Compiler tree | Local execution |
| --- | --- | --- | --- |
| [LLVM #2476](https://github.com/atto-lang/atto-source.llvm/pull/2476) | `30a5753a33629936b5fdba11da7afeab850f6ed3` | `f1d6df73e2598b748cfa28b6ec71350c549a3230` | 32/32 native library cases, including the registered borrow-range and file-text modules and rejection of the hosted unit from core. |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `b8f4f300223e825249196bde0637ec39e6a504e3` | `4b6420842d688f293f55d4c470123c94c203a9be` | 19/19 library cases. The arena program passed 56 assertions and 352 differential cases. |
| [.NET #1247](https://github.com/atto-lang/atto-source.net/pull/1247) | `5fc4be4a961fcc9ec503e7c757e13aa58d21dc61` | `f321162d32341b65551571970efdb43ea027c4e1` | 134 self-tests. The file-text guest executed through CIL and checked the embedded source digest. |

LLVM and .NET embedded the same file-text module bytes with SHA-256
`39dbd1caaec38c72c0a6e32f163d4ae22d38b1372f072c962af512551aacfc8d`.

The allocation capacity guest in [common-source #475](https://github.com/atto-lang/atto-common-source/pull/475)
compiled through the LLVM executable listed above and returned 42 natively.
It used upstream candidate commit `104b580442db89057decba2babd44f47e8c8c6ea`
and tested both backend capacity floors and the signed limit. Its local source
import exercised the proposed arithmetic before compiler registry adoption.

## December 30 ownership and guest receipts

The committed-source audit was rerun against trusted common-source main
`0f556354c4c2996f3cce4e1f27f0e929a7e9665f`. The following public default-branch
snapshots report the shared fraction of tracked production .atto bytes.
They establish source ownership. Registry admission and guest execution require
their own evidence.

| Public backend | Compiler commit | Compiler tree | Core | Alloc | Std | Total |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Java | `d3bcde292a6ad4c529087f8cb273295a9a36ab96` | `32ce6e27aa4504778d3aa2d96008ad895f05c87c` | 28.47% | 13.40% | 35.59% | 29.08% |
| LLVM | `c5d2b58fabc9e56ff06341c7452a06bda2ee4d29` | `26de5e6426618280d97b967400b9a1c7e433ed6b` | AUDIT_FAILED | AUDIT_FAILED | AUDIT_FAILED | AUDIT_FAILED |
| Rust | `b52252d2f1ae3f92362e2cffb4b87f4389afd2a1` | `a820ed6eb672fd1d0b20cf5754ca2642d344e9d2` | 53.29% | 56.47% | 64.55% | 61.04% |
| .NET | `d38bf6d7c4432c5293896238db516cd14e9ecf31` | `9929bcd0a9c51f9cfdd2642dfd5952817f142c76` | 48.93% | 39.07% | 66.69% | 61.41% |
| Cranelift | `9d01474245c193fbd65e3daf6beb9c483a94547f` | `65c89fc0fddb1ba39e625d0fc752d65d5f90095c` | 52.78% | 58.73% | 72.29% | 66.55% |
| JavaScript | `5f5e9c08545375d9c7e1fedb17a9648b777b7482` | `78abfc0083a3b7d75f4fae5de793dbb72b0a7893` | 52.14% | 43.35% | 73.77% | 65.01% |
| Forge | `f53e12f53658703f60b980fec051defa09003523` | `d1b98d75b0f01f31eb3a9fe132cde2374ec366ce` | 56.51% | 41.90% | 73.77% | 66.98% |
| HDL | `731784a10faa840d744fd63e236a97b183ff826e` | `3529d42c4ed5daac047eb880c746900fa23c18a5` | 52.83% | 0.00% | 5.41% | 17.76% |
| Wasm runtime | `96d88e4402fe0b920abcda2d98918bfa4321d150` | `b9202b45aab3c33fcda5020e13fbf73391a3db74` | 55.65% | 55.78% | 75.63% | 70.14% |
| Realtime | `74732291bcbc1f95fc9dfd66d72684f18396bedc` | `803de1b2e483ef5eaed4202ed1bd3cc34e3d9740` | 11.80% | 0.00% | 0.00% | 6.49% |
| Atto | `cd534f295fbb903783a6ed5f075442d612bcde85` | `7614719597c5ca3cd6fb553778207205eff89ac2` | 34.73% | 37.13% | 30.74% | 33.85% |

HDL's freestanding profile applies the sharing floor to core. The alloc and
std columns report repository inventory only. The LLVM audit rejected a
tracked numeric module whose imperative syntax changed without a matching
lock update. Its exact ownership ratio is unavailable at that commit.

| Draft | Exact commit and tree | Local execution and ownership |
| --- | --- | --- |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `a72fe2049cf98d5419637104859b2adef4aa8ce6` / `7f7873e6c1335ca4865c9870df53016860aa4761` | 19/19 compiled library cases, 56 arena assertions, 352 differential Wasm cases, wrong-oracle rejection. 43 pins; core 56.56%, alloc 60.83%, std 64.55%. |
| [.NET #1247](https://github.com/atto-lang/atto-source.net/pull/1247) | `9afa6c4029efe958d60e1f25273d38d138ace2d4` / `3915f323444eb03701eeda63b5589bdf46e297aa` | 141/141 managed suite entries, 10 executed library guests, seven denials, seven explicit unsupported. 42 pins; core 54.78%, alloc 39.07%, std 66.97%. |
| [LLVM #2620](https://github.com/atto-lang/atto-source.llvm/pull/2620) | `3f4d09edfa263b8ceb335fd3ac03c42319cc352c` / `d796996aabe9dd3d371879a9b0ca767647bcf449` | 32/32 native library cases; 64 borrow model vectors and seven mutations. Restored valid audit with 56 profiled units, of which 52 are shared files; core 38.54%, alloc 18.86%, std 70.49%. |
| [Common #475](https://github.com/atto-lang/atto-common-source/pull/475) | `3377f476b7b41bb252b0b924bd9d44e5e68bdd32` / `eacd46d760acc981225366ea23f37d64bf9b2073` | 16 profile and 42 source/layer tests; native LLVM fixture returned 42 across all 16 cases, including floors 4, 8 and 16. Candidate source compiled by relative import. |

The Rust and .NET drafts both pin common-source commit
`f3a44e2ab4daa7e8f6672fc6da6d069c56bbf5cb` with tree
`3cbd6c08cbda5941b99cfe6c63fec9f775b68378`. Rust used toolchain 1.85.1
and compiler SHA-256 `cd3b2d894b729128a29216c8813bcb6691d68a37e9af8db72d86328c51f061e9`.
The .NET suite used SDK 10.0.405. Four .NET borrow-range
guests exercise 64 contract vectors and four signed-i64 bounds through the
ordinary registered module. Each verifies the embedded SHA-256
`b3d763362d91f304ab37bca7de2957741bb1c644fcc358129e3517afe15688f8`,
which matches the LLVM wrapper. Scalar range and capacity calculations
leave ownership and allocation enforcement to the compiler and runtime.
The LLVM draft retains a declared local numeric variant. An attempted
full pin refresh rejected general nonliteral scalar update arrows in
the native frontend. Explicit source revisions and variant hashes maintain
the ownership audit while that compiler capability is expanded.

The prospective capacity-growth module and a .NET floor-16 delegation
wrapper also compiled through the .NET source module compiler on the same
head as the .NET draft. Both CIL guests returned 42 and witnessed capacity
source SHA-256
`93810d2d85783622093b87edfb0bdc75079cfbfb1b17ab18a48acd509b7f5609`.
The production allocator wrappers depend on a landed common-source pin.

### Hosted public common-source recovery

[Origin run 52682014373](https://github.com/atto-lang/atto-common-source/actions/runs/52682014373)
completed with zero allocated jobs. After a successful
[source-free carrier probe](https://github.com/networking-components-test/atto-ci/actions/runs/52683947929),
the public common-source Git tree was copied through connector Git objects
and every one of 2,607 blob paths, modes and hashes was independently compared.
The verified private carrier (repository ID `1459025812`) ran its own local
checkout of carrier commit `54ab3e72959b010a87c57bfb08cf5534c75e4a7b`,
carrier root tree `2f0fa9c4dfe206b668a2e752b28cfc64d1191ccb` and source subtree
`eacd46d760acc981225366ea23f37d64bf9b2073`.

[Hosted job 163047978836](https://github.com/networking-components-test/atto-ci/actions/runs/52685027031/job/163047978836)
ran eleven successful steps on runner `1000000550`. Its locally materialized
synthetic source commit `6c16170e98305e33c4f565a92e5e773ab6c9b310` had the
original exact root tree. It passed 42 source/layer tests, 4 endian tests,
16 backend-profile tests, 38 immutable-pin/tool tests, Clippy and formatting,
five profile emissions, two UTF-8 arithmetic SMT checks and one native C++
allocator host test. The carrier job qualifies those commands on the exact
source tree. Origin required checks are outstanding and compiler draft hosted
checks remain unexecuted.

## Canonical syntax refresh and portable arena padding

The LLVM, .NET, Rust and Java drafts now pin the same trusted common-source
revision, `0f556354c4c2996f3cce4e1f27f0e929a7e9665f` (tree
`2c553c8bd07df8d99a2239ef6ae366da03a3c16a`). This refresh preserves their
compiler-owned import registries and independent scalar policy witnesses.

| Draft | Compiler commit / tree | Core | Alloc | Std | Local execution |
| --- | --- | ---: | ---: | ---: | --- |
| [LLVM #2620](https://github.com/atto-lang/atto-source.llvm/pull/2620) | `cbfbf60a44652cf4fafbafa49969e7a52ffd4f2f` / `4e41003002623936280ce4f8c063840d74cb12a6` | 41.84% | 18.93% | 70.46% | 32/32 native library cases; 26 intrinsic scalar arrow guest executions and 11 diagnostic denials; 2 hosted-policy native guests (56 canonical vectors). |
| [.NET #1247](https://github.com/atto-lang/atto-source.net/pull/1247) | `f50bdac016ab7213988a270221b3d8cdb62294ad` / `f3d53f7dc76e589475d5456c265e60d93862e389` | 54.60% | 39.16% | 66.95% | 141/141 suite entries, 11 executed library guests, seven denials, seven explicit unsupported; 56 arena assertions and 352 CIL differential cases. |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `87d8d0431deedfff966f5b35815642350f3c3511` / `31fe3aaf98841106d40667cce079dd87bd59523d` | 59.92% | 60.85% | 65.22% | 27/27 compiled Wasm library cases, including newly registered core, alloc and std policies; 56 arena assertions, 352 differential cases and wrong-oracle rejection. |
| [Java #4019](https://github.com/atto-lang/atto-source.java/pull/4019) | `33d6410b8d8d347fae2cf66f6c198ab76255455b` / `c6cf6eb4d93aa96e7f7df600c28db043a53b913c` | 31.10% | 15.06% | 35.54% | 28 launcher cases (21 positive and seven denials); 53/53 executed targeted JUnit tests; 56 arena assertions, 352 differential cases and wrong-oracle rejection. |

LLVM supports explicit checked intrinsic scalar update arrows in statement and
index-loop contexts, allowing canonical numeric source to replace the temporary
local variant. The remaining LLVM complete variants are Option, Result and
arena. The managed and Wasm arena registries now link both the core bounds and
alloc lifecycle policies. .NET and Rust also link the shared borrow-range and
file-text units through their normal compiler paths. All four ownership
audits pass. The local LLVM hosted-policy sanitizers ran with ASan leak
detection disabled for macOS; Linux workflow settings are unchanged.

Java now registers and packages eight additional units, with seven canonical
bodies and a retained owned-string formatting variant. The 43-unit profile
includes 39 shared files and four whole-file variants. Java core/mem keeps its
previous implementation because runtime ownership lowering rejects canonical
scalar arrows (`E_COPY_FORBIDDEN`). Alloc/text_fmt retains its previous owned
String update implementation because the type checker rejects the canonical
arrow (`E_COPY_GRAPH_UNPROVEN`). Both variants are excluded from shared-byte
credit. Relative to the Java base pin, the .atto-only ratios moved from
28.47% to 31.10% core, 13.40% to 15.06% alloc, 35.59% to 35.54% std, and
29.08% to 29.70% overall. Local JVM execution used the Truffle fallback
interpreter because the installed JVMCI/Polyglot versions differed; optimized
JIT and Native Image execution remain outstanding. Java origin [CI run
52690163356](https://github.com/atto-lang/atto-source.java/actions/runs/52690163356)
completed with zero jobs scheduled.

The shared core arena padding candidate in
[common-source #572](https://github.com/atto-lang/atto-common-source/pull/572)
has commit `199d97fcbd094238657177f395fea71e49497b07` and tree
`163a017004a0a117d62579f0c8bce808e5410a09`. It computes the remainder using
the power-of-two alignment mask after the existing bounds checks. Rust's
checked division proof cannot establish a nonzero divisor from the alignment
helper, so its local variant uses the candidate body with SHA-256
`27586381eb9a0c3a36dd71ebb6157e3c52728804cd2d04702e5136ea00965b45`.
That variant is excluded from shared-byte credit until the candidate lands.
The same candidate wrapped in a module has SHA-256
`c472fde2c33e6abcd43d62709e1825bb1a1bb22ff13a2669413cf28b3252df5c`.
Its compatible 13-case arena fixture returned 42 through local LLVM native
execution, .NET CIL and the Java launcher using the exact wrapped candidate
through a relative import; the Rust registry guest and 352-case differential
exercise the exact candidate body. The shared host reference
checks all 63 positive power-of-two alignments against widened signed
arithmetic. These results do not confer physical allocator authority.

Common #572 also passed the authorized private alternate hosted
[byte-contract job 163060464037](https://github.com/networking-components-test/atto-ci/actions/runs/52688846223/job/163060464037)
with all 11 steps successful. Its origin
[run 52688444358](https://github.com/atto-lang/atto-common-source/actions/runs/52688444358)
failed before a job ran because of the source organization Actions budget.
The carrier subtree matched the candidate tree across all 2,614 tracked
paths, modes and blob SHAs. Carrier commit
`63ccae4df2c844b00a36d03fbe406641e3f5fd77`, tree
`922396572c33d76e6079758e36c01b9628c8aff6`; runner-local synthetic commit
`a96d36dabb8041fff057b1099bb964deebeb6fce` reproduced the exact source tree.
Executed commands covered 42 canonical tests, the alignment oracle, 16 backend
profile tests, immutable locks, SMT and the shared allocator host test.
Origin required checks and independent reviews remain outstanding.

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

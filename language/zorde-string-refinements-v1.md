# Zorde string refinements and freestanding admission (candidate v1)

**TARGET / NOT EXECUTED by Atto compilers.** This extends the existing [opaque newtypes contract](opaque-newtypes-bounds-const-generics-v1.md), [type declarations](type-declarations-v1.md), and normative [core/alloc/std layering](core-alloc-std-libraries-v1.md). It does not ratify a second descriptor ABI, change declaration grammar, or remove any backend's fail-closed admission gate.

## Syntax and identity

The website's historical preview uses `define type Z = string with length < 4 and length > 1;`. The current type-declarations contract instead separates `define type ... as`, `declare type ... =` (contract/linking), and `denote type ... =` (complete transparent type binding). Proposed aligned spelling:

~~~atto
denote type Z = string with length < 4 and length > 1;
denote type Username = string with min_length 3 and max_length 32;
denote type ASCIIName = string with min_length 2 and max_length 20 and chars ascii_letters;
~~~

These RHS refinements remain a candidate grammar extension. Do not silently normalize historical syntax or treat an unresolved declaration as construction authority. Transparent refinements retain their predicate when aliases expand; nominal distinctions use the existing newtype contract. A compiler-generated checked conversion on a resolved refined alias is proposed, not an ordinary member lookup on a runtime type value. A nominal newtype uses its existing checked constructor contract.

## Predicate semantics

For valid Unicode text, length counts Unicode scalar values, including combining marks and supplementary characters, not UTF-8 bytes, UTF-16 code units or grapheme clusters. Reject malformed UTF-8 and unpaired surrogates at the representation boundary. Do not normalize, fold case, trim or transliterate. Character policy `ascii_letters` is exactly U+0041..U+005A or U+0061..U+007A. It is independent of the length predicate, case insensitive only in the sense that both ranges are admitted; no locale or equivalence is used.

Normalize the exclusive integer comparison bounds of Z to the closed interval [2,3]. Check arithmetic before converting exclusive bounds; a bound that overflows or produces an empty/nonrepresentable interval is a compile error, never a wraparound. Reject negative min/max shorthand, contradictory predicates, unknown policies and unsupported representations. Compiler static proof and runtime predicate consume the same normalized semantics. Distinguish the semantic predicate from an operational byte/work quota; a resource refusal does not change the type's mathematical domain.

## Layering and authority

* `core`: a borrowed, stable text/byte view, checked Unicode scalar measurement, pure interval/character predicate, fixed-size status, no heap, host, scheduler, reflection, callback, or hidden allocation. Enforce a target-profile resource bound before scanning dynamic input. Reuse one scanner, not a new UTF implementation.
* `alloc`: owned strings, dynamic Value trees, immutable descriptor snapshots, registries and allocated reports; require an explicit allocator. Construction either transfers stable ownership or validates the exact detached snapshot that is returned. No check-then-reparse or mutable-alias proof.
* `std`: hosted I/O, stream and protocol adapters. Pure buffer codecs may live in core or alloc if their dependencies permit; do not force bare-metal validation to import std.
* Compiler: generate statically linked validation metadata from the resolved declaration. Existing runtime `zorde.scalar/v1` and compiler `ores.type-constraint.v1` are distinct; extend a versioned compiler descriptor deliberately, without interpreting an old integer descriptor as a string descriptor. Bind identity, normalized predicates, policy revision, and ABI to the authenticated compiler artifact. Runtime metadata/status/ValidationReport does not authorize a refined value.

`Z.try_from(raw)` should return a real checked Result. A constant proven valid may elide the check; an unknown value must take a genuine error path on refusal. Borrowed validation alone does not mint an owned Z. Mutation/replacement is allowed only with invariant-preserving operations or a fresh checked construction. Unchecked casts, raw imports, deserialization, actor DATA, FFI, reflection and hot reload may not forge a refinement. Supervisor CONTROL remains a separately sealed runtime protocol.


## Compiler-to-core logical projection (first candidate slice)

The following is a logical contract, **not a new serialized wire ABI**. Preserve the existing Java `oreslang.refinement.v1` digest encoding, existing runtime `zorde.scalar/v1` descriptors, and the separately scoped `ores.type-constraint.v1` integer catalog unchanged.

| Logical field | Admitted representation |
| --- | --- |
| base / metric | string / Unicode scalar length |
| minimum / maximum | inclusive exact signed-i64 values, 0 <= minimum <= maximum |
| character policy | 0 any; 1 ASCII letters; 2 ASCII uppercase; 3 ASCII lowercase |
| exclusions | empty for this first interval-only character-policy projection |
| type identity | structural predicate or compiler-resolved nominal identity |
| policy revision | explicit, fixed by the compiler contract |

Use a distinct versioned, domain-separated compiler fingerprint for the extended predicate when its ABI is ratified. A length-only digest cannot authenticate an ASCII predicate. The runtime preflight receives only the interval, policy and actual borrowed-input byte count/budget. The byte budget is not part of the semantic type fingerprint. Existing length-only descriptors with holes must retain those holes through their existing path; do not project them to an interval-only character validator. Unknown versions, policies, nonempty holes in this slice, arbitrary where clauses, and unrepresentable constraints refuse admission. Han remains on its existing separately qualified path; Unicode policy numbers 4 and 5 remain reserved.

Normalize by intersecting inclusive bounds with [0, INT64_MAX]. For exclusive comparisons, check the signed-i64 endpoint before adding/subtracting one. Negative shorthand is invalid; ordinary comparisons against negative constants may be redundant or contradictory. No floating-point narrowing. For the first slice, eq/gt/gte/lt/lte and min_length/max_length lower mechanically; ne is not silently erased. The compiler may conservatively prove structural entailment via interval containment and policy inclusion (uppercase/lowercase subset of ASCII letters subset of any). For an empty-only source interval [0,0], all admitted character policies hold vacuously; no special optimization is required. A nominal value may not change identity just because its predicate entails another.

Checked construction must be tied to the exact validated stable payload, exact compiler-resolved type, admitted descriptor and error/success path. A public descriptor, metric, host reference result or runtime status is never construction authority. Unknown provenance cannot be repaired by rehashing metadata. Keep executable admission closed until compiler/linker and guest tests prove the complete bridge.

The companion host-only test `conformance/zorde-string-projection-reference.mjs` exercises normalization and policy entailment; it does not establish parser admission, wire compatibility, compiler proof, or actual guest execution.

## Evidence and rollout

Use [the string refinement corpus](../conformance/zorde-string-refinement-v1.json) for independent guest admission checks. Measure scanner and predicate host references separately from guest execution. Native tests must cover constant proof/refusal, dynamic Result success and failure, exact Unicode decoding, mutation and alias invalidation, forged schema and wire inputs, wrong-type handling, AOT and freestanding target limits. Require exact SHA/toolchain, actual executed steps and negative oracles. No browser promotion until real guest Wasm supports the feature.

Reuse Java [#792](https://github.com/atto-lang/atto-source.java/pull/792) and [#1092](https://github.com/atto-lang/atto-source.java/pull/1092), rather than duplicating descriptor and proof work. Runtime follow-up [Zorde #101](https://github.com/atto-lang/atto-serialization-and-validation/pull/101) extracts a bounded predicate; it is not a nominal-construction proof or certified core module. All guest backends remain NOT_EXECUTED for this combined candidate.


### Symbolic proof and cross-backend qualification

Run `z3 conformance/zorde-string-projection.smt2` with a pinned solver version; require exactly nine `unsat` results followed by two `sat` controls, with no errors or unknowns. The model abstracts a valid Unicode scalar string by its length and three presence bits (ASCII upper, ASCII lower, other). Each occupied category contributes at least one scalar; every admissible shape has a representative. It establishes sound interval/policy entailment and constructive counterexamples for interval mismatch or positive-length policy mismatch, plus the empty-only conservative gap and exclusive signed-i64 normalization. It does not prove the UTF-8 scanner, AST parser, backend lowering, representation limits, resource handling, or checked-value authority.

Each compiler must independently qualify the following cells against the same pinned corpus and solver model. Reference-only and source inspection receipts are not guest receipts.

| Backend | Parser/metadata | Predicate/entailment implementation | Actual checked guest | Physical allocation evidence |
| --- | --- | --- | --- | --- |
| Java | Candidate #2713 | Candidate #2713 | NOT_EXECUTED | NOT_EXECUTED |
| Rust | Unqualified | Unqualified | NOT_EXECUTED | NOT_EXECUTED |
| LLVM | Unqualified | Unqualified | NOT_EXECUTED | NOT_EXECUTED |
| Forge | Unqualified | Unqualified | NOT_EXECUTED | NOT_EXECUTED |
| Cranelift | Unqualified | Unqualified | NOT_EXECUTED | NOT_EXECUTED |
| .NET | Unqualified | Unqualified | NOT_EXECUTED | NOT_EXECUTED |
| Wasm | Unqualified | Unqualified | NOT_EXECUTED | NOT_EXECUTED |
| JS | Unqualified | Unqualified | NOT_EXECUTED | Target-specific, unqualified |

For each backend record source SHA/tree, exact spec corpus and solver blob, compiler binary/profile, generated artifact hash, real positive and negative guest outcomes, and allocation instrumentation scope. Require length and policy mismatches to refuse conversion; preserve original payload identity where applicable; disallow a raw descriptor from minting a refined value. Check proof-elided and dynamic conversions against the same oracle. Record supported target/AOT modes individually; never infer native AOT parity from a host interpreter or Wasm success.


### Executed core-only guest and scan arithmetic proof

The earlier exact common-source snapshot `6cf0cae17284fe99432dd1ec50c53eeebb79090b` (tree `2c98ba2e32351fa6843dc779681d6c5fadcf7d5c`, 1245 tracked blobs) and Rust compiler `788b1a71e74c9624cbee2c1bf115b183d3d4dbbb` (tree `357c767dfb31e3e41847fb09634197b9e0fca57f`, 1927 tracked blobs) have a core-only Rust-to-Wasm receipt: [carrier run 47187284836](https://github.com/athlet-o/atto-ci/actions/runs/47187284836), job 144542720855, five successful recorded steps, rustc 1.100.1 and Node 24.22.3. The 47-assertion generated guest returned 0; a separately compiled deliberately false oracle returned 1. Guest SHA-256s: `4ec700a419f2f51348674f742b45360812bf98a1fa6b1f3060682f4afad7340b` and `eb2e73400b7ed28ccc6f6a0a2add4e3cbdd786674c1c701684f2d105853e11d8`. Source SHA-256s: `594ffafa8a3bc23d5d280d008c7b7d0c73b3dc58f6d6b55b024bcad5da6dcccb` and `3fda8d78bc9ca272fd461b8a15c98ee0dc5a17d9c3b5af8178a3e8cda5fe5895`. Runner ID is not exposed by the connector, so complete runner provenance remains incomplete. This is observed executed core behavior on an older exact snapshot, not current-head CI, typed checked construction, independent Wasm compiler parity or noalloc proof. The checked-guest column above remains unchanged.

The arithmetic companion `conformance/zorde-borrow-count.smt2` proves five scan obligations: initial invariant, in-bounds representable read, preservation of count/index bounds, final representability and representable one-past-end. Two SAT controls show that a count increment of two or omitting remaining-storage admission breaks the corresponding guarantee. Require five UNSAT followed by two SAT results. Executed locally with libZ3 4.13.3; exact blob `ba1151056bac2554879eb6addd84deedd0bc5040`. Mathematical signed-i64 bounds are proven subject to admitted storage, stable extent and at most one completion per byte; alias exclusion, actual memory layout and machine-code equivalence remain separate proof obligations.


### Independent JS core guest and memory/checked promotion proof

Carrier [run 47189464238](https://github.com/athlet-o/atto-ci/actions/runs/47189464238), job 144550589425, recorded seven successful steps, verified common-source d73c6393a88c5dfd3ab52d5721894bd779fc1630 (tree 9cb6eebf9fc7cca25584e4a133f9426a91f08312, 1245 blobs) and JS be6ff2738b5b5610c4de02ab98c42f2ffba3cde8 (tree 6e24956825527198ee4d65cf9bbe9f0304f80cce, 1109 blobs), ran 26/26 shared host test groups, emitted identical positive/negative source digests to the earlier Rust receipt, and compiled/ran both via program-v2. ESM SHA-256s 836d2ea1187d2daabebcde5e33042b2a578d15545956011616cc54a18847d8bb and 4a8d6050cef7675ad48a363da00261903fb2b9f998ef876392bd0ede5136cb83. The scalar-v1 profile refused conditional IR; do not promote it. Runner ID not exposed. Two independent core-only compiler profiles now have observed executed behavior on earlier pinned snapshots; neither qualifies typed construction, current head or physical allocation.

Run `z3 conformance/zorde-memory-contract.smt2` and `z3 conformance/zorde-checked-promotion.smt2`. Each must produce eight UNSAT and seven SAT results in order, excluding the echo labels. Both ran locally with libZ3 4.13.3.0, exact Git blobs e02dc5e586149277979155bdf4990cf2aa2e3b83 and 0e7a727386edd4bdd8e48533c78fc2a2c7c38a8b respectively. The memory model uses widened 33-bit offsets/ends for the candidate 32-bit linear-memory coordinates, 65-bit native address arithmetic, and authenticated region/epoch premises. It does not ratify an ABI or prove a backend memory representation. The promotion model uses abstract immutable content identities, assumes exact copy equality, semantic entailment and atomic publication, fences stack escape and suspension, and makes failed allocation preserve the modeled prior state. It is not a proof of actual allocator rollback, pointer identity, generation wrap, concurrent alias exclusion, or no-copy lowering. Backends may refuse escape rather than allocate; no promotion is required for noalloc profiles. Compiler-generated evidence must be private to the checked operation, not authenticated solely by a caller-supplied descriptor, raw pointer, hash or epoch.

Next implementation gate: use independent frontend and actual guest receipts for checked construction, stale/foreign generation refusal, allocation failure, same-plan widening, and stack lifetime escape/suspension. Do not infer these from the shared scalar guest result.


### Independent LLVM native core guest

Carrier [run 47189572443](https://github.com/athlet-o/atto-ci/actions/runs/47189572443), job 144550984517, eight successful recorded steps, independently verified common-source d73c6393a88c5dfd3ab52d5721894bd779fc1630 (tree 9cb6eebf9fc7cca25584e4a133f9426a91f08312, 1245 blobs) and LLVM compiler ae3c6234096900c56d405bdc5c3d2ecdd7174569 (tree 5180d87bca0b4133c311ecc0bbead588c20a9c9e, 4413 blobs). Actual atto-llvm build emitted IR from both identical pinned source digests; clang 21.1.8 produced ELF64 native artifacts with -O2 -fno-lto. Positive returned 0, negative 1. Separate -O1 ASan/UBSan builds with leak detection and halt-on-error returned 0 and 1 as expected. Positive native executable SHA256 e22f59f15c77c1b2cdea017c22bb2e324ffe956f25c20abfc05a2e188663067c; negative 5ceb86bd5e16850e4bc6f2ae53222a5ffe09290ae688ea6648c293b88f1b2a94. Runner ID is not exposed. This gives three independent core-only compiler profiles on historical pinned snapshots; it does not certify the full current-head tree, typed construction, bare-metal or zero-allocation behavior. Sanitizers are runtime checks, not a proof of allocation absence.

# Core source identity and deterministic UUID macros v1

**Status:** owner-requested feature; proposed normative details. Compiler/library implementation and executed guest parity **NOT_EXECUTED**. Depends on the merged [contextual macro invocation contract #216](https://github.com/atto-lang/atto-spec/pull/216) and [freestanding library layers](freestanding-library-layers-v1.md). Complementary to [debug expression macro #466](https://github.com/atto-lang/atto-spec/pull/466); no change to its operand or diagnostic effects.

## Public placement and syntax

The compiler exposes source-context primitives via `core.meta`; portable identity wrappers live in `core.meta`, `core.uuid`, and `core.trace`. They are compile-time macro exports, not runtime functions. Hosted `std.meta`, `std.uuid`, and `std.trace` re-export the same definitions; logging adapters remain hosted. No mandatory allocator, runtime reflection, OS, or std dependency for the core APIs. Portable reference sources belong in atto-common-source; production libraries and expansion implementations belong in each atto-source.* backend. Names and prelude policy below are proposed API details.

```atto
import namespace meta from "core.meta";
import namespace trace from "core.trace";
import namespace uuid from "core.uuid";

const file_name = expand! meta.gen_file_name();
const routine_id = expand! meta.gen_routine_id();
const site = expand! trace.gen_trace_id();
const stable_site = expand! trace.gen_trace_id(const "payment-failed");
const named_id = expand! uuid.gen_uuid(const "payment-service");
```

For hosted code, importing the trace macro into scope permits:

```atto
if Some(err) then
    stdio.log("error is").add_trace(expand! gen_trace_id()).send();
    return Err(err);
fi
```

These are target examples, not executed guest fixtures. The canonical macro grammar requires explicit `const` for value arguments and `type` for type arguments. Owner clarification (2026-12-03): the invocation operator is `expand!`, followed by the statically resolved macro name `x` (or qualified name). In the existing parenthesized argument grammar, write `expand! x()` or `expand! x(const value)`. Do not introduce Rust-style `x!()`, `trace_id!()`, or ordinary `x()` as alternate macro invocations; this feature adds no shorthand or bare-name grammar. Bare value arguments and suffix-bang shorthand are not admitted by this proposal. No new keyword or implicit runtime-to-macro resolution. All macro arguments must be closed compile-time values. Qualified imports obey normal visibility, ambiguity and freestanding rules.

| Macro (core namespace) | Expanded value |
| --- | --- |
| meta.gen_file_name() | static string, basename |
| meta.gen_file_path() | static string, logical package-relative path |
| meta.gen_line_number(), gen_column_number() | unsigned 1-based coordinates |
| meta.gen_package_name(), gen_module_name() | static string |
| meta.gen_routine_name(), gen_routine_signature() | static string |
| meta.gen_source_location() | immutable SourceLocation value |
| meta.gen_file_id(), gen_routine_id() | Uuid |
| meta.gen_type_id(type T) | Uuid |
| uuid.gen_uuid(const name) | Uuid, package-scoped |
| uuid.gen_uuid(const namespace, const name) | Uuid, caller-selected namespace string scoped to package |
| trace.gen_trace_id() | coordinate-based Uuid |
| trace.gen_trace_id(const label) | routine-scoped stable labeled Uuid |
| trace.gen_trace_id(const file_name, const routine_id) | coordinate-based Uuid with explicit context; file_name string and routine_id Uuid |
| trace.gen_trace_id(const routine_key, const label) | stable Uuid with explicit routine_key string |
| trace.gen_trace_id(const file_name, const routine_id, const label) | file-scoped labeled Uuid |

Two-argument overloads resolve by static types (string/Uuid vs string/string); no guessing based on contents. The explicit stable routine key must be unique per package; it is intentionally not the auto-derived Uuid. Reusing a stored compile-time value in log calls is allowed. Re-expansion at another source site is not equivalent to reuse of that value.

## Identity and portability

Choose a stable manifest package identity independent of build version, checkout directory, backend and host; require it when generating IDs, reject missing or ambiguous identity. Package display name alone is not sufficient. The compiler must supply canonical logical source paths and semantic routine/type declaration keys (including module, receiver, overload/signature and generic declaration identity, excluding backend mangling). Their versioned encoding must be standardized across backends before parity certification. Anonymous routines use compiler-defined lexical declaration identities; no claim of stability under rearrangement. Routine-only operations outside a routine reject. Coordinates count Unicode code points, one-based, over logical source lines; CRLF and LF are equivalent. Paths use '/' separators, nonempty package-relative components, no '.' or '..', no absolute paths, case-preserving; invalid UTF-8 and unpaired surrogates reject. The portable logical-path profile also rejects leading/trailing/repeated separators, backslash, NUL, and an initial ASCII drive letter followed by a colon (including drive-relative spelling). Validate rather than silently normalize at the identity codec boundary; filesystem resolution and physical-to-logical mapping remain the resolver's responsibility. This applies to the FILE, TRACE_SITE, and actual-origin-path field of TRACE_SITE_EXPLICIT; supplied file_name in explicit trace forms is a separate user-provided identity string. No implicit Unicode normalization. Compiler-supplied identities never include host user names, machine paths, timestamps, random numbers or build SHA.

Source-context operations use the user-visible invocation origin, not library definition locations. Nested forwarding macros preserve original origin; multiple generated sites from a single origin use a deterministic expansion path of child indices in canonical expansion order, independent of optimizer and backend. The same semantic source site has the same ID across inlining, optimization and generic instantiation. If provenance is missing or ambiguous, reject instead of substituting generated line numbers. Coordinate IDs can change when code moves; labeled IDs exclude all coordinates and expansion indices, and require unique labels per identity scope. For file/routine rename stability use explicit routine_key + label with unchanged package identity; automatic routine keys need not survive rename.

## Canonical UUID profile

Atto source identity v1 uses SHA-256 truncated to the first 16 bytes with RFC 9562 UUID version 8 and RFC variant bits: byte 6 = (byte 6 & 0x0f) | 0x80; byte 8 = (byte 8 & 0x3f) | 0x80. This is an Atto-specific UUIDv8 profile, not UUIDv5 or a claim that all UUIDv8 algorithms interoperate. Uuid is a 16-byte value, canonical network byte order; lowercase hyphenated text is optional formatting, not its runtime representation.

Canonical preimage = ASCII bytes "atto.source-id.v1" + zero byte + fields. Each field is a 4-byte unsigned big-endian byte length followed by exactly that many bytes. First field is ASCII domain, second field is package identity UTF-8. Remaining fields in order:

| Domain | Additional fields |
| --- | --- |
| named | name UTF-8 |
| named-ns | namespace UTF-8, name UTF-8 |
| file | normalized logical path UTF-8 |
| routine | canonical routine declaration key UTF-8 |
| type | canonical type key UTF-8 |
| trace-site | path UTF-8, routine key UTF-8, line u32be, column u32be, expansion path |
| trace-site-explicit | supplied file_name UTF-8, routine UUID raw 16 bytes, actual origin path UTF-8, line u32be, column u32be, expansion path |
| trace-label | canonical routine key UTF-8, label UTF-8 |
| trace-label-explicit | explicit routine key UTF-8, label UTF-8 |
| trace-label-file | supplied file_name UTF-8, routine UUID raw 16 bytes, label UTF-8 |

Expansion path is zero or more u32be child indices (empty for direct invocation). Integers and binary fields are length-framed like strings. Reject overflow, empty package/key/label, malformed metadata and compile-time budget exhaustion before emission. The profile must not silently change; future versions require explicit compatibility/migration. IDs are not secret, authentication tokens, random request IDs, or mathematical collision-free identifiers. Reject distinct known preimages mapping to the same UUID within the complete available build inventory; reject multiple distinct declared trace sites with identical labeled preimage. Repeat references to the same declaration/expanded literal are valid. Independent builds may require manifest reconciliation to detect conflicts. Do not claim global uniqueness.

## Expansion, runtime and tools

Expansion produces a typed literal or immutable static data before executable IR. The implementation may perform hashing in the compiler process; no guest SHA code, RNG, runtime macro engine, heap allocation, file read, environment lookup or source-location introspection is required for identity generation. Core string values are borrowed static views, not owned heap strings. Logging/formatting/transport have their own effects and allocation profiles; this contract does not certify those. AOT lowering preserves exact bytes; compile-time input dependencies (path, routine key, origin, package identity, algorithm version) must invalidate incremental cached artifacts where relevant.

Optional build trace manifest maps UUID to build identity, source path/span, routine key, label, expansion provenance and algorithm profile; output deterministic and sorted by UUID. Manifest and compiler diagnostics are separate from guest execution; embedding paths and exporting manifests require explicit build policy. AttoIndex, AttoProfiler and AttoDebugger may consume it. A source-site UUID is distinct from dynamic distributed trace/span/request identity.

## Acceptance and qualification

- Verify byte-exact shared known-answer vectors for canonical framing and SHA-256/UUID bit masks across Java, Rust, LLVM, Forge, Wasm, .NET, Cranelift and JS.
- Test domain separation, ambiguous string concatenation, UTF-8/CRLF, path remapping, overloads, generic reuse, nested expansion origins, two sites on one line, duplicate labels, simulated collision rejection, malformed and missing metadata, non-constant arguments, import ambiguity and wrong argument types.
- Test relocation: coordinate IDs change; routine-scoped label survives edits within the routine; explicit routine_key + label survives source moves and renames. Test same source on different hosts and incremental rebuilds.
- Verify framed encoding injectivity for fixed schema (not SHA collision freedom), UUID bit constraints and provenance preservation; check negative mutants and retain exact receipts.
- Compile and run real guest fixtures, inspect linked native AOT and core-only import/allocator closure, and distinguish PASS/FAIL/UNSUPPORTED/NOT_EXECUTED per backend. Require exact head SHA, toolchain and executed CI steps. No implementation or verification claimed by this proposal.

## Framing injectivity and UUID bit invariant

Let F(x) = BE32(length(x)) || x for byte strings of length at most 2^32-1. For a fixed schema and fixed profile prefix P, define E(x1,...,xn) = P || F(x1) || ... || F(xn). A partial inverse D verifies P, reads exactly four bytes as an unsigned length, consumes exactly that many bytes, repeats for the schema's field count, and requires end of input. Truncated fields, length overflow and trailing bytes reject. For each admitted field, D(F(x)) = x and advances by exactly 4+length(x). Induction on the fixed field count gives D(E(tuple)) = tuple. If E(a)=E(b), applying D yields a=b. Since the domain and package are themselves framed fields and each domain selects a fixed schema, equal encodings also imply equal domain/package. This proves injectivity of the canonical byte framing, not of any non-injective text preprocessing, SHA-256, truncated hash, UUID or untrusted declaration resolver. The six overwritten bits leave at most 122 digest bits; collision detection remains necessary.

For every byte b, ((b & 0x0f) | 0x80) >> 4 = 8, and ((b & 0x3f) | 0x80) >> 6 = 2, by disjoint mask bit positions. The profile consequently always emits version 8 and variant 10 regardless of the digest. This is an algebraic argument, not a mechanically checked theorem or guest proof.

The shared reference corpus and independent Java host implementation in [atto-common-source #246](https://github.com/atto-lang/atto-common-source/pull/246) test all ten domains and a finite 65,025-pair framing round-trip/uniqueness model. A backend consuming the corpus must still verify its source metadata, macro binding and typed constant lowering separately. No suffix-bang invocation is added.

## Resolved context projections and cache equality

Let C = (package, path, routine, line, column, expansionIndices) contain already resolved metadata. Forwarding is the identity function on C. A generated child at index i appends i to expansionIndices, retaining every other component. Induction on the number of forwarding operations shows they do not change any projection of C. Distinct sibling indices under the same parent produce distinct canonical expansion-path byte strings and therefore distinct framed preimages, by the framing inverse above. This is not a guarantee of distinct truncated hashes.

Coordinate identity projects all of C. Routine-scoped label identity projects only (package, routine, label). Explicit routine-key label identity projects only (package, explicitRoutineKey, label). By substitution, changing fields absent from a projection leaves its preimage and therefore its deterministic UUID unchanged; changing any admitted projected component yields a different preimage. Distinct labeled source declarations with the same preimage still require the build-level duplicate-label diagnostic. An immutable copy of the expansion index sequence is required if retained. The compiler must independently establish resolved context authenticity and canonical child order; this projection law cannot establish these.

Cache reuse must compare the relevant exact projection plus profile/version and other expansion-semantic dependencies, not UUID equality or a non-unique hashCode alone. Equal complete dependencies imply identical deterministic output; different dependencies require re-evaluation or a separately proved equivalent reuse. This is an abstract contract, not an implemented incremental cache or proof of actual expander provenance.

Independent Java host context checks in [atto-source.java #1758](https://github.com/atto-lang/atto-source.java/pull/1758) and a bounded Node reference in [atto-common-source #246](https://github.com/atto-lang/atto-common-source/pull/246) each exercise 4,096 nested coordinate/child tuples. The Node model additionally detects omitted child indices, accidental coordinate-sensitive labels and loss of package scoping as negative controls. Neither model admits actual Atto macro expansion.

## Build-local identity inventory admission

A build-local inventory maps a UUID to the exact canonical preimage and, for a labeled trace declaration, its resolver-issued declaration identity. Registration validates and encodes the input before state changes. If the UUID is present with a different preimage, reject as a collision. If the preimage is equal but the labeled declaration identity differs, reject as a duplicate declaration. Exact replay is idempotent. An absent UUID is inserted only if both entry and retained-payload budgets admit the new entry. Ordinary non-label identities have no declaration token. A labeled identity requires a nonempty resolved declaration token; it is not hashed into the label UUID. The resolver, not the source label or a truncated digest, establishes that token.

Induction on admitted operations preserves the invariant that every admitted UUID has one canonical preimage and at most one labeled declaration identity: the empty map satisfies it; insertion creates a previously absent key; replay preserves the map; rejected registration preserves the map and accounting. Bounded inventory limits must reject rather than silently evict, since eviction loses collision and duplicate detection. This argument assumes authentic resolved declaration identities, a deterministic codec, and complete registration of all relevant declarations; it does not establish SHA collision freedom or actual expander integration.

Java #1758 and the independent shared-source #246 model enumerate all length-five histories over six synthetic registration operations (7,776 histories, 38,880 transitions, 22,592 admitted and 16,288 rejected). The deliberately colliding UUIDs are test inputs, not discovered SHA collisions. Models cover duplicate labels, replay, collisions, absent declaration identity and a two-entry limit. The Java host implementation also tests retained-payload limits. These are finite host checks, not unbounded machine-checked proofs, executed guest macro tests, or native AOT certification.

## Logical source coordinate adapter

An implementation maps an invocation offset in the exact immutable decoded source snapshot to one-based logical line and Unicode scalar column. CRLF and LF each consume one logical newline; no coordinate is assigned inside CRLF or inside a UTF-16 surrogate pair. Proposed portable v1 admission rejects isolated CR and malformed Unicode anywhere in the snapshot; this is a new profile detail requiring backend agreement, not a claim about current lexer behavior. Empty source and end-of-source positions are defined. Offsets in bytes, UTF-16 units or another backend-specific encoding must be translated using that exact snapshot; a raw backend offset is not a canonical column. Tabs and combining scalars count individually, not as display cells or grapheme clusters.

The reference Java adapter scans the whole snapshot per lookup to validate it. A production compiler should validate/index once per immutable source snapshot and reuse the index, with bounded resources and invalidation on source changes. This reference does not establish parser offset authenticity, macro-origin attribution or incremental performance.

Java #1758 and shared-source #246 provide independent host checks over all 256 four-scalar rows drawn from ASCII, a non-ASCII BMP scalar, a combining scalar and a supplementary scalar. Each verifies 5,120 coordinate comparisons, 263 rejection controls and two boundary positions. The shared Node reference also distinguishes two deliberately incorrect coordinate-counting policies. Actual lexer integration and guest macro execution remain unverified.

### Indexed coordinate equivalence

For a validated UTF-16 snapshot, let L be the sorted sequence of logical line start offsets (including zero), and S the sorted sequence of high-surrogate offsets of valid supplementary scalars. For an admitted offset o, let j be the largest index with L[j] <= o, and define rank_S(x) as the count of elements of S strictly less than x. The canonical coordinate is (j+1, o-L[j]-(rank_S(o)-rank_S(L[j]))+1). No newline lies between L[j] and an admitted o on that line. Each BMP scalar consumes one code unit, each supplementary scalar consumes two, so subtracting one for each complete supplementary scalar gives the exact scalar count. Offsets inside CRLF or supplementary pairs are rejected separately. This establishes equivalence to sequential counting for valid snapshots, not parser-offset provenance.

The Java reference index performs two linear construction passes, then binary searches sorted line/supplementary offsets for each query. Its implementation-specific maximum is 4,194,304 UTF-16 units per snapshot; this is not a normative source-size limit. It retains the original immutable source and at most N+1 integer index entries for N UTF-16 units. Each query takes O(log(L+1)+log(S+1)) time, where L and S denote the respective array lengths here, and does not rescan the source. An independent UTF-8 reference consumes all 6^5 sequences of the same six tokens. Locally executed corpus: 7,776 snapshots, 46,656 valid boundaries, 12,960 invalid UTF-16 interior positions and 38,880 invalid UTF-8 interior positions; Java additionally executes 100,000 indexed queries on a million-unit snapshot. This is host differential evidence, not a timing benchmark or actual compiler/AOT qualification. A backend must consistently define its decoded snapshot boundary (including any BOM policy) before calculating coordinates.

### Raw parser offsets versus canonical provenance

A backend may retain its original lexer line/column for diagnostic or adjacency purposes while separately recording the raw invocation start offset. The raw offset must be associated with the exact immutable snapshot used for parsing and converted with the canonical coordinate index before it enters an identity projection. Raw offsets are never part of the canonical UUID preimage. An externally supplied token list, synthetic AST, or separately parsed template fragment does not establish a direct outer-snapshot offset; missing provenance must remain explicitly unavailable until the compiler can verify and remap it. This distinction does not change the ordinary language grammar or the mandatory expand! macro invocation form.

Java #1758 adds candidate lexer/parser offset propagation while retaining legacy diagnostic coordinates. This source-level integration is not yet full-compiler tested. A separately executed token/index compatibility check uses manually constructed tokens; it does not establish actual lexer/parser behavior. Template-fragment remapping and authentic snapshot binding remain outstanding.

### Native UTF-8 coordinate index

For an admitted UTF-8 byte offset o and logical line start L, let E(x) be the sum of (encoded length - 1) of non-ASCII scalars whose starts are strictly before x. The scalar column is o - L - (E(o) - E(L)) + 1. Each admitted offset is a scalar boundary, with interior CRLF offsets separately rejected. Hence byte lengths minus their excess over one recover the same scalar count as the UTF-16 index. This argument assumes strictly validated UTF-8; reject overlong sequences, surrogate scalars, values above U+10FFFF, invalid continuation bytes, incomplete sequences and isolated CR under this proposed coordinate profile.

LLVM #859 adds a C++17 host coordinate index with a local four-MiB input limit and immutable snapshot lifetime, including CTest registration. Its corpus compares 46,656 valid boundaries and rejects 38,880 interior offsets across all 7,776 five-token snapshots. Exhaustive two-byte admission agrees with an independent closed predicate for all 65,536 byte pairs (18,050 admitted; 47,486 rejected). GCC 14.2 and Clang 17 ASan/UBSan each executed the standalone corpus, including 100,000 indexed queries and ten invalid-input controls. This bounded validation and arithmetic argument do not establish full UTF-8 parser integration, authentic source provenance or guest execution.

### Snapshot-local source-site admission

A parsed snapshot owns an immutable association from parser-issued direct source-site identities to raw offsets in exactly that snapshot. Admission requires membership of the original site identity in the association; coordinate equality, structural equality of AST metadata, and matching source text are not evidence of membership. Construct a new association for a newly parsed snapshot, including when its text is unchanged. Do not persist host object identities in UUID preimages or incremental cache keys. Canonical identity values still depend only on their specified projections. Template fragments, reconstructed syntax and external token streams require explicit provenance remapping before enrollment.

Given a fixed association A and canonical coordinate function C for its immutable source, the admitted mapping is C(A(s)) when s belongs to the domain of A, and rejection otherwise. Copying the builder at publication preserves A independently of subsequent builder mutation. Distinct snapshot-issued site identities cannot become admitted by equality of their values. This argument assumes enrollment occurs only in the trusted parser path; it is not cryptographic attestation or proof of the entire parser.

Java #1758 introduces an opt-in parsed-source entry point and an indexed-coordinate bridge to already resolved context values. Independent Java and Node host association checks each passed 1,024 valid lookups, 64,512 cross-snapshot rejections, and 1,024 rejections of equal-valued but unbound objects, across 64 snapshots with 16 enrolled sites each. The Node model includes structural-key and mutable-builder aliasing negative controls. The Java parser integration and the full compiler remain unexecuted. The local Java site and source bounds are implementation budgets, not language-wide source limits.

### Scope and disjoint trace overload admission

For the existing 14-operation identity adapter subset, only the automatic routine ID, automatic coordinate trace, and routine-scoped labeled trace require an enclosing routine. File metadata, coordinates, file/type/named identities and explicit trace contexts do not require an enclosing routine; their other required metadata must still be resolved and valid. An absent routine is distinct from an empty or invented routine key. Explicit forms are admitted outside routines under this proposed scope policy, pending backend agreement. The broader metadata surface in the public table still requires implementation.

After authenticating the compiler-owned trace macro family, select by the exact typed argument sequence: (), (String), (String, Uuid), (String, String), (String, Uuid, String). These five signatures are pairwise disjoint; length distinguishes different arities, and type at argument two distinguishes the two arity-two signatures. Every other sequence is rejected. In the finite universe of String, Uuid and resolved TypeKey argument categories and arities zero through three there are 1+3+9+27=40 sequences, of which exactly five are admitted. Other arities and argument kinds fail closed. String contents are never coerced to Uuid for overload selection.

Java #1758 executes the 40-shape test, 11 scope-independent bindings, three routine-only rejection controls, and existing identity/registry regressions. Shared-source #246 independently executes the finite signature model. A source-level bridge from parser-enrolled sites to already resolved value evaluation is authored; it checks snapshot membership before registry mutation. Its integration test deliberately supplies a fixture binding rather than exercising actual macro-family resolution and remains unexecuted. No new source syntax, resolver bypass or guest lowering is implied.

### Opt-in scalar emission boundary

A compiler may enroll exact, already authenticated macro declarations with compiler-owned metadata operations. Enrollment is not inferred from spelling, source body, annotations, or structural equality; ordinary resolution and visibility checks still apply. The enrolled declarations and original parser snapshot must belong to the same compilation program. An unenrolled declaration with an identical name remains an ordinary user macro. For the initial Java slice only the four zero-argument file name/path and line/column operations may emit ordinary string or integer literals, after verifying the original source-site association. This does not authorize UUID coercion to string or an integer pair in executable IR. Production library authentication and import binding remain required before making this opt-in path reachable through public compiler entry points.

Coordinates in the admitted u32 range [1, 4294967295] embed exactly in a signed i64 by zero extension. The shared SMT-LIB model source-identity-coordinate-widen-v1.smt2 verifies positivity, upper bound and low-word round trip (three UNSAT counterexample queries), with SAT controls for sign extension and dropping the highest bit. This is a bit-vector property of the representation, not verification of Java or native lowering. Java #1758 locally exercises identity-based enrollment (256 successful scalar evaluations, 16,128 foreign and 256 equal-valued declaration misses, six invalid enrollment controls). Its opt-in actual MacroExpander branch and parser-dependent literal emission tests are authored but not yet executed. No source-language core library binding or guest execution is claimed.

### Native typed codec and bounded frame arithmetic

LLVM #859 adds a compiler-host C++17 codec admitting the ten canonical domains using typed text, UUID, coordinate and expansion-path fields. The codec validates UTF-8, the portable logical-path profile, exact domain arities and field kinds, and a one-MiB canonical preimage budget. Its output UUID is a 16-byte value; executable guest AST/IR lowering is separate.

For retained preimage length u, new field length n, four-byte length prefix and cap M, admit only when u <= M-4 and n <= M-u-4. The shared QF_BV source-identity-frame-budget-v1.smt2 model verifies that the admitted sum u+4+n stays within M, cannot wrap below u, and admits only u32-representable lengths; conversely, bounded inputs whose mathematical sum fits the cap satisfy the guard. Four counterexample queries are UNSAT. Removing either guard permits a SAT counterexample. The model uses 64-bit sizes and a one-MiB cap; this proves arithmetic properties, not container allocation behavior or the full encoder.

Actual standalone GCC and Clang ASan/UBSan executions with OpenSSL SHA-256 passed all fourteen shared UUID vectors, thirty-nine path rejection controls and ten additional field rejection controls, 4,096 distinct framed coordinate/expansion preimages with repeatable UUID values, and the exact preimage-size boundary. The native LLVM Support SHA-256 wrapper and its CTest registration are authored but NOT_EXECUTED. No production macro binding, parser integration, guest AOT or backend-wide parity is established by these host checks.

### Native inventory parity and budget invariant

LLVM #859 implements a single-threaded, build-local inventory of UUID to exact canonical preimage and optional resolver-issued site token. A matching UUID with different preimage or labeled site is rejected; exact replay is idempotent. New insertion requires an available entry slot and enough retained payload capacity. Given used bytes u, cap M, preimage bytes p and site bytes s, require u <= M, p <= M-u and s <= M-u-p before adding p+s. The shared QF_LIA source-identity-inventory-budget-v1.smt2 model establishes under nonnegative unsigned-64 representability assumptions that subtraction and addition are exact, next used bytes stay in budget, next entry count remains representable and bounded, and fitting insertions satisfy the guard. Four counterexample queries returned UNSAT and both omitted-guard controls returned SAT. An earlier direct bit-vector attempt timed out on one query; the integer model proves the arithmetic invariant, not the complete C++ implementation or memory allocator.

Native payload accounting uses UTF-8 bytes, while the Java implementation accounts retained site strings as UTF-16 units times two. These are host implementation resource budgets, not canonical identity semantics or identical acceptance thresholds. Site validation and production resolver-issued token authenticity require backend agreement. The native registry accepts a supplied digest function; synthetic digests in the test exercise collision rejection without claiming actual SHA-256 collisions. A production caller must supply the canonical digest and cannot expose this seam to guest code.

GCC and Clang ASan/UBSan independently executed 7,776 histories and 38,880 transitions each (22,592 admitted, 16,288 rejected), exact byte accounting after every transition, seven further rejection controls and exact-cap replay. This matches the aggregate Java reference model; it does not establish cross-backend full compiler integration, authenticated resolver behavior, concurrent use, or native guest execution.

### Canonical digest-backed native inventory and mask equivalence

The LLVM compiler-facing inventory wrapper fixes the digest to LLVM Support SHA-256 at construction; no injectable digest argument is exposed by that wrapper. The lower-level native inventory retains its synthetic-digest seam for host model tests. Its exact preimage comparison remains mandatory. UUIDv8 replaces six bits in the first 128 bits of a SHA-256 digest, leaving 122 retained bits. For arbitrary 128-bit inputs a and b, the masked UUIDs are equal if and only if the retained bits are equal. Changing discarded bits alone cannot affect the result. The shared QF_BV model source-identity-uuid-mask-equivalence-v1.smt2 was executed with Z3: three UNSAT counterexample queries establish these mask properties, and two SAT controls demonstrate the extra-retained-bit mutant and distinct prefixes with equal masked UUIDs. This is a property of the mask, not a finding of a SHA-256 collision or a bound on actual hash collision probability.

The native codec test now exercises real SHA-256-backed inventory admission for all fourteen known-answer vectors and 1,024 labeled admissions, exact replays and duplicate-label rejections, including full-entry-cap rejection with unchanged retained accounting. Local GCC and Clang ASan/UBSan runs used OpenSSL SHA-256; the LLVM Support wrapper is authored and selected by the existing CTest target but remains uncompiled locally because LLVM development headers are unavailable. Production macro dispatch, compiler-level resolution, and guest AOT qualification are still outstanding.

### JavaScript host codec and network-order field proof

JS #630 introduces an independent Node compiler-host typed codec for the ten source identity domains, distinct from the incremental declaration identity profile. Locally executed Node 22.16.0 tests passed all fourteen shared known-answer UUIDs, thirty-nine path and twelve additional field rejection controls, 4,096 distinct canonical preimages with deterministic replay, UUID value-copy ownership and the exact one-MiB preimage boundary. Its two tested blobs match the committed files. The codec assumes trusted already resolved inputs, uses node:crypto SHA-256, and is not yet connected to macro resolution, canonical source coordinates, inventory registration, a browser compiler or guest lowering.

The shared QF_BV model source-identity-u32-network-v1.smt2 establishes that concatenating the four high-to-low byte projections of an arbitrary u32 recovers the original word, that this encoding is injective, and that concatenation of two encoded u32 expansion indices preserves both ordered values. Local Z3 execution returned UNSAT for all three counterexample queries and SAT for both negative controls (byte-order reversal and dropping the first path component). These are representation-level facts, not full compiler verification or proof of UUID hash injectivity.

### JavaScript host inventory and exact safe-integer budget

JavaScript #630 implements the Node compiler-host identity inventory using canonical SHA-256 over the exact retained framed preimage, with no injectable digest in its public host constructor. Site tokens are assumed resolver-issued, checked as nonempty well-formed strings, and counted in UTF-8 bytes as in the native registry. The cap and entry count must be positive JavaScript safe integers. With the invariant 0 <= used <= cap <= 2^53-1 and both incoming payload lengths between zero and one MiB, the guarded subtraction and addition operations stay exactly representable. The shared QF_LIA model source-identity-js-safe-budget-v1.smt2 produced two UNSAT counterexample queries (guarded safety and converse) and one SAT omitted-site-bound control. This is a mathematical argument under stated bounds, not a proof of the JS engine or compiler.

Local Node 22.16.0 executed seven test groups: the existing four codec groups and three registry groups. Across 7,776 histories (38,880 transitions) using actual SHA-256, the registry agreed with its independent abstract admission model on 22,966 admissions and 15,914 rejections. This intentionally differs from the earlier synthetic-collision model's totals because the distinct named fixtures retain distinct actual UUIDs. A further 1,024 labeled admissions, exact replays, and duplicate-site rejections passed, with retained-byte accounting and capacity controls. The actual SHA-256 collision branch was not forced by this suite. No production JS compiler binding, browser support, or guest AOT execution is claimed.

### JavaScript coordinate and inventory host checks

JS #630 now includes a UTF-16 coordinate index with immutable private snapshot state, sorted line starts and supplementary-scalar offsets, and binary-search queries. Its generated test corpus covers 7,776 snapshots, 46,656 valid boundaries, 12,960 invalid interior offsets, 100,000 indexed queries and invalid source/offset controls. A concurrently added SHA-256-backed inventory was retained rather than duplicated. Its local model test executes 38,880 transitions (22,966 admitted, 15,914 rejected), using actual distinct digest inputs rather than the Java/LLVM synthetic collision fixture; these totals are not directly comparable to the forced-collision model. All nine local codec, registry and index test groups passed on Node 22.16.0. The initial JS codec head also received successful bootstrap CI, but this does not qualify later heads or source-language macro execution.

The shared QF_LIA source-identity-coordinate-step-v1.smt2 checks the scalar-count recurrence for UTF-8 and UTF-16. Assuming units minus cumulative encoding excess equals the current scalar count, adding a non-newline scalar of width w and increasing excess by w-1 advances the scalar count by exactly one. Three UNSAT counterexample queries verify the two step invariants and their equality; two SAT controls distinguish raw encoding-unit counting. This proves an arithmetic induction step, not parser provenance, newline admission, or full index implementation correctness.

### Exact cross-host admission transcript and abstract transition partition

The shared real-SHA admission transcript fixture uses the six operations: trace-label ("routine","a") at "site1"; the same label at "site2"; named "b", "c", "d"; and the same trace-label with missing site. Package is "pkg"; each of the 6^5 histories starts with a fresh inventory with two entry slots and a nonbinding 4096-byte payload cap. History digits are consumed least significant first. Each transition emits ASCII history:step:operation:outcome:entryCount followed by LF, where outcome is the canonical lowercase UUID string or "reject". The independent Python reference and actual Java, Node.js, GCC/OpenSSL and Clang/OpenSSL ASan/UBSan host implementations each produced 22,966 admissions and 15,914 rejections and the identical SHA-256 transcript digest 22a089a0ad2d9cff415978ce7bdb2ec530e9460839714da4a0a9acaf93bc10da. All 38,880 transitions per implementation are represented in this receipt; it does not assert mathematical hash injectivity or equal backend-specific byte accounting. Java, JS and LLVM regression sources are committed; the new JUnit and LLVM-backed CTest integrations are not locally executed.

The abstract single-key transition model defines replay as valid input with an existing entry and equal preimage/site, and insertion as valid input with no existing entry and available capacity. The alternatives are disjoint. The shared QF_LIA source-identity-admission-partition-v1.smt2 executed four UNSAT counterexample queries: disjointness, unchanged count/bytes on rejection, exact replay independent of capacity, and rejection of mismatched existing entries. Two SAT controls demonstrate unsafe UUID-only equality and unnecessarily requiring insertion capacity for replay. This is an abstract transition proof, not whole-compiler verification.

### JavaScript snapshot context and exact identity dependencies

The Node host context in JS #630 combines the immutable Unicode coordinate index with snapshot-local site membership and already resolved package, logical path and optional routine keys. Enrollment is explicit and identity-based; equal-valued objects from another snapshot do not authenticate an original site. This host API does not yet bind to the production parser or loader. Its local 65,536-site and 128-expansion-depth limits are implementation budgets, not new language-wide limits. It covers file, routine, coordinate trace and routine-label projections; explicit trace overloads and the remaining metadata operations are separate.

For a value-cache dependency use the exact canonical framed preimage, not the resulting UUID or an unverified digest. For coordinate traces the package, logical path, routine key, canonical line/column and ordered expansion path are relevant. For routine labels only the package, routine key and label are relevant. Coordinate changes and path relocation may therefore invalidate the coordinate identity while preserving the label value. CRLF/LF source edits preserving canonical coordinates preserve the coordinate projection. This is a value dependency rule, not permission to reuse a prior build's inventory admission: the current trusted site token and exact preimage still require admission in the current inventory. Other compiler dependencies remain necessary for full macro expansion cache reuse.

The abstract QF_BV source-identity-projection-v1.smt2 model represents field identities as symbolic eight-bit tokens, not actual hashes. Four UNSAT queries verify the two exact tuple projections, stable labeled relocation and the separate site-equality replay condition; two SAT controls show omission of expansion path and value-only admission reuse. The earlier concrete framing argument is separate. Local Node 22.16.0 ran all fourteen source-identity test groups successfully, including 1,024 enrolled site lookups, 64,512 cross-snapshot rejections, 1,024 equal-value unbound rejections, 4,096 canonical coordinate/child UUID comparisons, immutable dependency copies and relocation/scope/duplicate-label controls. Production parser provenance, incremental cache wiring, complete macro resolution and guest lowering remain unverified.

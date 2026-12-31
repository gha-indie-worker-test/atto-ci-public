# Canonical type digests for upgrade, mail and persisted state v1

**Status: DRAFT proposal; no compiler, runtime or guest implementation; NOT_EXECUTED.** Normative target for review. It defines how "the same type" is decided **across code generations, processes and stored data**. It does not change in-compilation type checking, grammar or ABI.

## 1. Problem

Several contracts depend on deciding that two types are the same across a boundary where the compiler that produced each side may differ:

| Contract | Text that needs a definition |
| --- | --- |
| [Ch. 27 §3.3](../spec/27-actor-heaps-stacks-and-hot-upgrade.md#33-heap-continuity-and-migration) rule 15 | "If the schemas are identical, the heap is kept as is." |
| [Ch. 27 §3.4](../spec/27-actor-heaps-stacks-and-hot-upgrade.md#34-mail-across-an-upgrade) rule 19 | Mail is delivered to N+1 "only if its message type is unchanged". |
| [Actor deployment API](../architecture/actor-deployment-api-v1.md) §1, §4 | Manifest binds "state schema" and "migration identities"; cohorts check directional request/reply/event schemas. |
| [IPC codec profile](../architecture/ipc-codec-profile-commitment-v1.md) | Commits to a 64-hex "shape digest" and "message ABI digest" without defining their preimage. |
| [Event-sourced actors](../architecture/event-sourced-actors-v1.md) §5, §8, §16 | Events and snapshots bind a "schema fingerprint"; the digest algorithm is an open decision. |

Existing identities do not answer this. `TypeId` ([markers, brands and structural identity](../language/markers-brands-and-structural-identity-v1.md)) is the canonical *declared nominal* type, and a Struct's identity is its module-qualified declaration ([record/struct layout](../language/record-struct-layout-v1.md)). Both are sound inside one compilation. Across generations, the same `TypeId` can name a declaration whose fields changed. Comparing names would keep a heap or deliver mail against a different layout. Comparing raw structure would merge distinct nominal types. Each backend inventing its own rule would split conformance.

## 2. Proposal summary

Define two compiler-computed, domain-separated digests:

- **`SchemaDigest(T)`**: the logical identity of a type's data: its nominal anchor and its full structure, with every referenced type replaced by that type's own `SchemaDigest`.
- **`LayoutDigest(T, profile)`**: `SchemaDigest(T)` plus the physical layout facts already required by [layout declarations rule 2](../language/define-layout-v1.md).

Chapter 27 and the deployment API then use digest **equality** as the meaning of "identical" and "unchanged", and key every migration by a `(from digest, to digest)` pair.

Prior art: Unison identifies definitions by a hash of their normalized syntax tree, with dependencies by hash and nominal types salted so equal shapes stay distinct. This proposal borrows only that identity rule for **data types**. It does not adopt definition-level code hashing, a code database, code shipping, or closure persistence.

## 3. Design rule: err towards "changed"

A false *changed* costs an explicit migration or a rejected upgrade. A false *unchanged* corrupts actor state or delivers mail against the wrong type. Whenever inclusion of a fact is in doubt, include it in the digest.

## 4. `SchemaDigest`

### 4.1 Included

1. **Kind**: Struct, class state, closed Record, enum, tuple, primitive, collection kind, callable type, actor reference type. Distinct nominal collection kinds stay distinct ([collection storage](../language/collection-storage-contract-v1.md)).
2. **Nominal anchor** for nominal kinds (section 5). Closed Records and tuples have no anchor; they are structural.
3. **Generic arguments** of an instantiated type, each by `SchemaDigest`, in formal order.
4. **Fields**: for each field, its identifier name as exact UTF-8 bytes (no case folding or normalization), its declared ownership/mutability mode, and the `SchemaDigest` of its type.
   - Struct and class fields: declaration order.
   - Closed Records: the canonical bytewise UTF-8 field order already defined for Record identity. Source order does not affect the digest.
5. **Enum variants**: name, payload fields per rule 4, and the discriminant, explicit or derived. Reordering variants whose discriminants derive from order changes the digest.
6. **Primitive exact form**: width, signedness and floating format; `int` aliases resolve to their profile-pinned concrete type first.
7. **Optionality and nullability** as part of the field type.
8. **Brands and markers** attached to the declaration, by their own declaration anchors. A brand is a nominal obligation; a changed brand set is a changed type.
9. **Callable types** (where a callable is storable or sendable): ordered parameter types, arity, return type, effects, ownership and lifetimes, per the [callable type identity rule](../language/unit-tuple-record-v3.md).

### 4.2 Excluded

- Comments, formatting, documentation and source spans.
- Method bodies and method signatures of a class or Struct. They do not change stored data. Protocol compatibility of methods is out of scope (section 9).
- Field default values and initializer expressions. They affect construction, not stored shape. A changed default that must rewrite existing state needs an explicit migration.
- External-name and serialization annotations. They belong to the codec shape digest (section 7.3), not the logical schema.
- Import spelling and aliases: aliases resolve to canonical identity before hashing.

### 4.3 Recursive types

Mutually recursive declarations form a strongly connected component. Hash each component as one unit:

1. Order its members canonically by nominal anchor bytes, never by source position.
2. Encode references inside the component as positional back-references.
3. A member's `SchemaDigest` is the component digest plus its position.

The result is independent of declaration order and file layout. A cycle with no nominal member has nothing to anchor it. Such a cycle can only pass through transparent aliases, and [recursive layouts](../language/recursive-layout-graph-wire-v1.md) rule 1 already rejects alias cycles.

## 5. Nominal anchor (open decision)

The anchor is what keeps two Structs with identical fields distinct.

- **Option A (recommended for v1): the canonical module-qualified declaration path**, matching the existing Struct identity rule. Renaming or moving a declaration changes its digest. An upgrade that only renames must declare it in the upgrade manifest as `renamed(old_path -> new_path)`. The compiler validates it by recomputing the old digest with the anchor substituted: if the digests then match, the rename is admitted as an identity migration with no data rewrite. Otherwise it is rejected.
- **Option B: a declaration ID minted once and stored with the declaration** (Unison's salted types). It survives renames without manifest entries, but it adds an identity token to source or to a lock file that tooling, formatters and merges must preserve.

Option A keeps source free of identity tokens, and renames of persisted or sent types are rare enough to declare. Moving to option B later is a digest-domain version change (section 7.1), not a silent reinterpretation.

## 6. `LayoutDigest`

`LayoutDigest(T, profile)` covers `SchemaDigest(T)` plus:
- layout declaration identity and version;
- target profile;
- alignment, field offsets, stride, tile width and field-group partition, as [layout rule 2](../language/define-layout-v1.md) already records them.

Two generations with equal `SchemaDigest` but different layout (for example a new layout declaration) need a representation migration, never an in-place keep.

## 7. Encoding

### 7.1 Digest

SHA-256 over a domain-separated preimage, lower-case 64-hex. This matches the existing IPC profile commitments. Domain strings:
- `atto.type-schema.v1`
- `atto.type-layout.v1`

Changing any rule in sections 4–6 requires a new domain string. Digests from different domains are never compared.

### 7.2 Preimage (target; exact byte grammar to be fixed with vectors)

A tagged, length-prefixed binary encoding:
- tag bytes for kinds and fields;
- unsigned 32-bit big-endian lengths for byte strings and lists;
- raw 32-byte digests for referenced types.

It has no textual pretty-printing step and no host-dependent integer widths. Lists that rule 4.1 orders canonically are emitted already sorted, and duplicates reject before hashing.

### 7.3 Relation to existing digests

- The IPC profile's **shape digest** should be defined as the payload's `SchemaDigest` combined with its serialization annotations under its own domain.
- The **message ABI digest** remains the codec ABI commitment.
- The event-sourcing **schema fingerprint** should be the event or snapshot payload's `SchemaDigest`. That closes one item of its §16 open decisions.

These are follow-up edits to those documents, not changes made by this proposal.

## 8. Use in hot upgrade

Amendments proposed for chapter 27 and the deployment API:

1. **Heap continuity (§3.3 rule 15).** The state schema is *identical* iff the generation-N and N+1 `LayoutDigest` of the actor state type are equal under the same target profile.
   - Equal: keep the heap.
   - Different: the manifest must name a migration whose identity binds `(from LayoutDigest, to LayoutDigest)`.
   - A missing or mismatched migration fails at `plan`/`validate`, before freeze, with `MigrationUnavailable`.
2. **Mail (§3.4 rule 19).** A queued message's type is *unchanged* iff its payload `SchemaDigest` is among the N+1 receive set.
   - If it is not, a declared message migration keyed `(from, to)` converts it.
   - Anything else is rejected to its sender as a typed failure.
   - Every queued message must carry the payload digest it was admitted under. The runtime records it at admission from the receiver's own verified manifest, never from the sender.
3. **Cohorts.** Directional compatibility between versions is checked per message kind by digest set intersection, plus declared migrations, plus the existing protocol constraints. Digest equality is necessary for direct delivery; it does not prove semantic protocol compatibility.
4. **Rollback.** A post-publication downgrade needs a migration keyed in the reverse direction. Its absence is `RollbackUnavailable`, consistent with deployment API §5.
5. **Manifest.** The immutable version manifest lists the state `LayoutDigest`, the receive/reply/event payload `SchemaDigest` sets, and the digest pairs of every migration.

## 9. Non-goals

- **Not compatibility.** Digest equality is identity. Width subtyping, structural assignability and protocol evolution stay with their existing rules and explicit migrations.
- **Not authority.** A digest grants nothing and does not replace signatures, capability checks or loader receipts. Only the trusted compiler computes digests, and the signed manifest binds them. A runtime never trusts a guest- or sender-supplied digest for its own types.
- **Not code identity.** No per-definition hashing of functions or methods, no independent hot loading of non-actor code (ch. 27 §3.0 unchanged), and no shipping or persistence of closures.

## 10. Conformance targets

Same-digest cases:
1. Closed Record fields written in a different source order.
2. Comment, formatting, method-body or field-default changes.
3. Mutually recursive declarations reordered within a file.
4. The same source compiled by two backends. This is a cross-backend parity requirement: every backend emits byte-identical `SchemaDigest` values, checked in compiler parity testing.

Different-digest cases:
1. A field renamed.
2. A field width changed, such as `i32` to `i64`.
3. A field's ownership mode changed.
4. A nested field type changed: the change propagates to every enclosing type.
5. Two Structs with identical fields but different anchors.
6. A brand added or removed.
7. A different generic argument.
8. Order-derived enum variants reordered.
9. The same `SchemaDigest` under a different layout declaration: only `LayoutDigest` differs.

Upgrade cases:
1. An equal `LayoutDigest` keeps the heap.
2. A different `LayoutDigest` without a migration is rejected before freeze, and live state is unchanged.
3. A queued message of a removed type is rejected to its sender.
4. A queued message with a declared `(from, to)` migration is delivered converted.
5. A rename-only upgrade passes under option A with a `renamed` entry and fails without one.

## 11. Open decisions

1. Nominal anchor: option A or B (section 5).
2. SHA-256 or BLAKE3. SHA-256 is proposed for consistency with existing commitments.
3. Whether user markers, which are not proofs, belong in the digest or only brands do. Section 3 argues for including both.
4. Whether a later **message contract digest** should cover receive/reply method signatures and effects, or whether [typed actor message contracts](TYPED_ACTOR_MESSAGE_CONTRACTS_V1.md) already suffice.
5. The exact preimage byte grammar, to be fixed together with published test vectors.

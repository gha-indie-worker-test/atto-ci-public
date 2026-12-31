# Grouped instance methods for classes and structs

Proposed v1 amendment. Backend parity and guest execution remain unverified.

Use `impl` to write an owner once when defining several out-of-line instance methods. Existing inline methods and standalone `mtd` declarations remain valid.

```atto
declare class Counter;

impl Counter as
    pub mtd base_value(): int { return 10; }
    pub mtd double_value(): int { return self.base_value() * 2; }
end
```

For a value type with a completed layout, the same syntax preserves value semantics.

```atto
define struct Sensor as
    pub value: int;
end

impl Sensor as
    pub mtd reading(): int { return self.value; }
end
```

## Grammar and elaboration

```ebnf
impl_block = "impl", owner_identifier, "as", grouped_method, { grouped_method }, "end" ;
grouped_method = [ "pub" ], "mtd", receiver_method_tail ;
```

Recognize the contextual header only at declaration scope. The tail is exactly the existing method grammar after the receiver, including return annotation and body delimiters. Each method consumes its own terminator. A block requires at least one method. Preserve the owner and member spans for diagnostics.

Elaborate each member to the corresponding `mtd (self: Owner)` before checking the effective method table. For example, the second example contributes exactly `pub mtd (self: Sensor) reading(): int { return self.value; }`. Omitted visibility stays private. V1 admits immutable receivers only. Use existing explicit syntax for mutable loans. Reject repeated receivers, free functions, static members, nested blocks, storage, constructors and inheritance clauses inside the block.

## Ownership and conformance

1. Apply [out-of-line attachment authority](out-of-line-receivers-constructors-and-state-v1.md#closed-namespace-completion) unchanged. Resolve a class or struct by exact nominal identity in the authenticated owner scope. No attachments to an imported type, alias, builtin, actor, interface, trait or structural shape. V1 excludes generic owners and blanket implementations.
2. Collect all blocks before resolving calls. Multiple blocks may supply disjoint slots. Use existing overload, override, trait-default and ambiguity rules. Reject duplicate implementations across blocks or declaration forms regardless of source order. Under namespace completion, a full class definition stays closed. Use a distributed class declaration for attachments. Only the existing compatibility profile permits mixed class definitions and attachments. Structs still require their own complete layout.
3. Preserve class identity, guarded state, struct value semantics, ownership and effect checks. Grouping introduces no allocation, boxing, implicit copies, new type, ABI slot or dispatch mechanism. A backend lacking the required value ABI must reject executable struct lowering.
4. [Nominal conformance](implements-receiver-conformance-v1.md) still requires `implements` on the owner. Grouped methods may discharge interface or trait requirements. Neither `impl I for T` nor `impl T implements I` is valid.
5. Build [structural witnesses](structural-member-witness-v1.md) from the same checked effective members. If interface `Readable` requires only a public compatible `reading(): int`, Sensor above can satisfy `~Readable` or `structural Readable` without satisfying nominal `Readable`. A private method or one exceeding the required effects fails the witness. Recompute downstream structural obligations when public methods change, including those required by `~Sensor`.

## Acceptance tests

Compare grouped and explicit versions for identical resolved method identities, diagnostics modulo spans, and observable AOT behavior. Split and reorder the Counter block and expect 20 from double_value. Repeat a slot using an explicit receiver and require a duplicate diagnostic. Reject missing owners, foreign owners, empty blocks and missing final delimiters. Check the Sensor witness with public and private visibility, then add the nominal clause and verify both paths. Require unchanged struct layout and no identity allocation. Run these cases independently on each backend.

The [Rust/Wasm draft](https://github.com/atto-lang/atto-source.rs/pull/2323) targets a bounded class compatibility subset and struct receiver parsing.

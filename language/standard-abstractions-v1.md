# Standard abstraction catalog v1

Proposed profile for [ASAC](https://github.com/atto-lang/atto-roadmap/pull/8). The inventory below describes contract roles. Backend execution remains unqualified.

| Construct | Role in a byte transfer |
| --- | --- |
| interface | Reader and Writer expose independent operations. A duplex endpoint can satisfy both. |
| trait | A checked default can implement a helper from required methods. Preserve its effect bounds. |
| struct | A cursor stores position and a bounded view. Passing it by value must respect its loan. |
| class | A file can own a hosted resource and its lifecycle. Borrowing it grants no close permission. |
| impl | An implementation body supplies behavior where the selected profile admits it. Resolve it under the existing nominal declaration. |
| type | An alias for a count preserves the underlying range obligations. |
| enum | Distinguish EOF, known progress, failure and indeterminate completion exhaustively. |

Follow [layering](core-alloc-std-libraries-v1.md) and [ByteBuffer](byte-buffer-v1.md). Freestanding core owns borrowed contracts, alloc owns budgeted storage, std binds files and devices. Follow [receiver conformance](implements-receiver-conformance-v1.md) and [explicit structural views](structural-member-witness-v1.md). An ordinary method match cannot prove transfer, immutability or sharing.

For each entry record owner, layer, construct, callable shape, receiver mode, effects, failure outcomes, loan end, authority and dispatch. Qualify a backend only with source, compiler revision, artifact and executed positive and negative cases. A host implementation qualifies only its own behavior.

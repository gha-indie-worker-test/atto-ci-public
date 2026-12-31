# String scalar snapshot v1

Proposed shared primitive contract for the typed JSON and CLI application. Compile `roundtrip.atto` as an ordinary native guest and require process exit zero. It verifies an independent scalar snapshot, checked empty and nonempty round trips (including astral and NUL), checked invalid scalar outcomes and replacement of a scalar array slot without mutating the original String. Record exact compiler/runtime/source identities and actual guest outcome per backend. This source fixture does not itself assert a passing implementation.

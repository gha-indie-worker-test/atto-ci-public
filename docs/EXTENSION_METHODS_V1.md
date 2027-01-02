# Extension methods

An extension adds a method to a type that is declared somewhere else, also to `int`,
`bool` and `string`. This page describes what the .NET compiler accepts. The rules come
from `atto-spec`, and the cases are in `extension-methods-v1` of
`atto-platform-conformance`.

```atto
extension mtd (int self) twice(): int { return self + self; }

pub fnc main(): int {
  val int n = 21;
  return n.twice();
}
```

The receiver can also be written as `(self: int)`. It is the first parameter of an
ordinary function, so a call costs the same as a function call. Nothing is looked up
while the program runs.

## Imports

An extension works in the file that declares it. Other files import it by name:

```atto
import extension is_even, clamped as limited from "atto.core/int_methods";

pub fnc main(): int {
  return 2.is_even() ? 50.limited(0, 42) : 1;
}
```

`import namespace ints from "./ints.atto";` does not make `n.is_even()` available. It
allows the explicit call `ints.is_even(n)`.

## Rules

- A method of the type always wins, so an extension with the same name as a method is
  refused where it is declared or imported.
- A private extension cannot be imported.
- `twice(21)` is refused. An extension of the same file is called on a value.
- `n.twice` without a call is refused. Extensions are not values.

| Error | Meaning |
| --- | --- |
| `E_EXTENSION_SHADOWS_MEMBER` | the type already has a method with this name |
| `E_PRIVATE` | the extension is not `pub` |
| `E_IMPORT_KIND` | the name is not an extension, or it is one and was imported as a function |
| `E_UNBOUND` | the file declares no such extension, or an extension was called as a function |
| `E_UNSUPPORTED` | an extension was used as a value |

The implementation is in `OwnedNominalExtensions.cs`, and the tests are in
`OwnedNominalExtensionTests.cs`.

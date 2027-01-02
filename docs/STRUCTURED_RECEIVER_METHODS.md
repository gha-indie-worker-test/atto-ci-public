# Void calls and methods outside a class in `compile-structured`

`oresnet compile-structured` accepts a call of a `void` function as a statement,
and methods declared outside their class when the class has no fields:

```atto
define class X as end
pub mtd (X self) hi(a: int, bool b): void { return; }
pub mtd (self: X) pick(int a, b: int) -> int { return a - b; }
pub fnc main(): int {
  val x = new X();
  x.hi(1, true);
  return x.pick(50, 8);
}
```

- The receiver is `(X self)`, `(self: X)`, `(X)` or `(X _)`. The last two give the body no `self`.
- A local may name its class: `val X x = new X();` or `val x: X = new X();`.
- The class may come before or after its methods. A method, like a function, must come before its first call.
- A method is private to its class unless it is marked `pub`.
- Two methods of a class may share a name if they take a different number of parameters. `int a` and `a: int` are the same parameter, so declaring a method in both orders is a duplicate.
- A `void` call has no value. It must be its own statement.

An instance of such a class has no state, so a method becomes a static helper and
no receiver is passed. An instance can only be used to call its methods.

For a class with fields, use owned nominal programs (`emit-owned-nominal-csharp`, or
`scripts/run-nominal-main.sh` to build and run one). There `(mut self: X)`, `(mut X self)`
and `(X)` may write the fields, `(self: X)` and `(X self)` may not, and the method may come
before its class.

Not lowered, and rejected: a class with a body, a `mut` receiver, actors, generic
or `trap` methods, files that also declare modules, a call statement that
ignores a value, and a `void` call inside a `::` body. `check` and `compile` accept void calls but not these methods.

The tests are `StructuredReceiverMethodTests`, which run the emitted assembly, and
the twelve programs shared by every compiler (`shared-parameter-order.yml`).

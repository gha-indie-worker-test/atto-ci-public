# `routine`, `void` and methods outside a class in `atto-cil`

`atto-cil --typed-scalar-v1` accepts `routine`, `void` functions, a call as a
statement, `->` or `:` before the result type, and methods declared outside their
class when the class has no fields:

```atto
define class X as end
routine check(int a, yes: bool) -> void { return; }
pub mtd (X self) hi(a: int, bool b): void { check(a, b); }
pub mtd (self: X) pick(int a, b: int) -> int { return a - b; }
pub fnc main(): int {
  val x = new X();
  x.hi(1, true);
  return x.pick(50, 8);
}
```

The receiver forms, `pub`, overloading by number of parameters and locals that
name their class follow [the same rules as `compile-structured`](STRUCTURED_RECEIVER_METHODS.md).
Two things differ:

- A function or method may come after its first call.
- A call statement may ignore a value. The call still runs, so an overflow in it still stops the program.

`routine` is compiled like `fnc`. This mode refuses all recursion, so a `routine` is never part of a cycle.

Not accepted: a class with a body, a `mut` receiver, and an instance local inside
a branch. The default mode of `atto-cil` is unchanged and has none of these forms.

`scripts/run-guest-main.mjs` runs one file. The tests are
`tests/typed-receiver-methods-cil.mjs` and the twelve programs shared by every
compiler, both in `shared-parameter-order.yml`.

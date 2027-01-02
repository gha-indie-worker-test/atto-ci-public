# Actor state migration blocks v1

For actors with other state types, messages and suspending receives, see
[Hot upgrade of a general actor](GENERAL_ACTOR_UPGRADE_V1.md). This page is about
serial `int` actors whose versions are linked into the program.

`oresnet emit-actor-generation-csharp Counter.atto --label V2 --out Counter_V2.g.cs`
emits one version of an actor as C# that is linked into the program. A running
actor can then move between the linked versions without losing its state, also
in a NativeAOT program and with the JIT disabled.

Fields with the same name are carried, and a new field starts from its literal.
A rename or a removed field needs an `upgrade from` block, and a
`downgrade to` block to come back. The syntax and rules are in atto-spec,
`proposals/actor-upgrade-from-syntax-v1.md`.

```atto
define serial actor Counter as
  state { let int average = 0; let int sum = 0; let int count = 0; }

  upgrade from (int scratch, int count, int total) as |old, s| -> {
    s.sum = old.total;
    s.average = if old.count eq 0 then 0 else Integer.div_trunc(old.total, old.count) fi;
    drop! old.scratch;
  }

  downgrade to (int count, int scratch, int total) as |cur, s| -> {
    s.total = cur.sum;
    s.scratch = 5;
    drop! cur.average;
  }

  receive(ActorMail<int> mail): void {
    self.handle_state(critical-write |s| -> {
      s.sum = s.sum + mail.value;
      s.count = s.count + 1;
    });
    self.send(self.handle_state(critical-read |s| -> s.sum * 1000 + s.count * 10 + s.average));
    return;
  }
end
```

- **Build time:** `--upgrade-from OLDER.atto` refuses a version that a live
  actor of the older one could not become, and gives every reason.
- **A failed block** (`Declined`), for example a division by zero, leaves the
  actor on its old state and code.
- **In a cohort,** a schema change with a way back can take part of the traffic
  and be rolled back, by hand or by the automatic canary. Without one it goes to
  everyone or to no one.

## Limits

- State fields are `int`, 1 to 16 of them, declared with `let` or `val`.
- `receive` takes `ActorMail<int>`, assigns state in write guards, and ends with
  one `self.send(...)`. Messages are sent with `Enqueue(..., mail)`.
- Expressions have constants, `+ - *`, comparisons, `and`/`or`/`not`, `if`, and
  `Integer.div_trunc`, `rem`, `mod`, `bit_and`, `bit_or` and `bit_xor`.
- The keyed shard table refuses these versions: a shard move does not carry the
  values of unread messages yet.

`ActorMigrationBlockChecks` runs the same `.atto` files as the LLVM, Cranelift
and Java compilers, in the managed suite and in the NativeAOT actor probe.

# Actor state migration syntax v1: `upgrade from`

Status: **PROPOSED**, awaiting an owner decision. Nothing here is admitted syntax and every case is `NOT_EXECUTED`.
Refines the placeholder syntax in [cbc-verified-hot-upgrade-v1](cbc-verified-hot-upgrade-v1.md) (CBC21).

## Problem

A hot upgrade carries an actor's state only when the change can be derived: fields with the same name and type are kept, and new fields start from a literal. Everything else is refused, at compile time where the check exists (atto-source.llvm #2508, atto-source.java #3953) and always at staging. So today nobody can rename, remove or retype a field, compute a new one, or roll back a schema change, because there is no way to say what should happen.

## Proposal

The new version of the actor says how to build its state from the old one:

```atto
define actor Counter as {
    let sum: int = 0;
    let average: int = 0;

    upgrade from (total: int, count: int, scratch: int) as {
        sum = old.total;
        average = if old.count == 0 { 0 } else { old.total / old.count };
        drop old.scratch;
    }

    downgrade to (total: int, count: int, scratch: int) as {
        total = sum;
        count = 0;
        scratch = 0;
    }

    pub fnc on_message(int amount): int { ... }
}
```

- The header lists the **complete** old schema, so the file can be checked on its own. With `--upgrade-from=<manifest>` the compiler also checks that this list equals the previous version's schema.
- `old` is owned by the block and exists only there. In `downgrade to`, the assigned names are the old version's fields and the bare names read the current state.
- Derivable upgrades need no block. Same-name, same-type fields are still carried when a block exists, unless the block assigns them.
- `downgrade to` is optional. Without it, rolling back after publication stays `ROLLBACK_UNAVAILABLE`.

## Rules

| Rule | Refusal | Case |
| --- | --- | --- |
| Every new field is carried, assigned once, or has a literal initializer | `E_UPGRADE_FIELD_UNSOURCED` | HU03 |
| Every old field is carried, read or dropped | `E_UPGRADE_FIELD_UNDISPOSED` | HU02 |
| An old linear field is moved exactly once or discharged by an authorized cleanup; `drop` alone is not enough | `E_UPGRADE_LINEAR_FIELD_LOST`, `E_UPGRADE_STATE_DUPLICATED` | HU04, HU05 |
| The block has no I/O, `await`, sends, spawns or unbounded loops, and allocates only in the staged heap | `E_UPGRADE_MIGRATE_IMPURE` | HU06 |
| The header equals the previous version's schema | `E_UPGRADE_MIGRATE_MISSING` | HU02 |

A trap inside the block, such as an overflow, aborts before publication and the old state stays live (HU07). A `downgrade to` block follows the same rules and runs as a fresh upgrade (HU08). It is compiled into the **new** version, because the old image was built before the new schema existed.

One block covers one previous schema. An actor may have several blocks with different headers; the compiler refuses two with the same one.

## Why this spelling

- **Not `migrate`.** `migrate! actor, destination` already means moving an actor to another place ([actor-lifecycle-bang-v1](../language/actor-lifecycle-bang-v1.md)), and the Java lexer treats `migrate` as a lifecycle word.
- **Inside the actor, not a separate `upgrade Counter from v1 to v2` declaration.** The block needs the actor's private fields, and a version cannot ship without its own migration.
- **Schema in the header, not a version number.** Version names would need a registry. The schema is what the runtime already compares.
- **An explicit `drop`.** A forgotten field is then an error rather than silent data loss.

## Alternatives

| Option | Gain | Cost |
| --- | --- | --- |
| `renamed from total` on a field | shortest form for the most common change | covers renames only, so a block is still needed |
| Separate `upgrade ... from ... to ...` declaration, as sketched in CBC21 | groups forward and reverse | needs version names and access to private fields |
| No syntax; the host supplies a migrator function | no grammar work | the compiler cannot check it, so the upgrade is not correct by construction |

## Decisions for the owner

1. Accept `upgrade from (...) as { }` and `downgrade to (...) as { }`? Recommended: yes.
2. Should several `upgrade from` blocks be allowed in v1? Recommended: yes, since fleets can skip versions.
3. Add `renamed from` as shorthand? Recommended: later, once the block works.

## After acceptance

1. Add the grammar and negative parser fixtures.
2. Extend the compile-time checks to accept a block that satisfies the rules. LLVM first: its fields are int-only, so the linear rule cannot be exercised there yet.
3. Lower the block to the existing pure migrator callback (`AttoActorStateMigrateV1` in LLVM).
4. Run HU02 to HU08 on each backend, then allow a schema-changing canary when `downgrade to` exists (HU15).

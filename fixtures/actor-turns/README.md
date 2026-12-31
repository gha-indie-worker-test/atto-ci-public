# Actor turns

Five small programs about what an actor keeps when it suspends or fails.

| Program | What must happen |
|---|---|
| `failed-turn-send` | A turn sends 5 and then fails, so 5 must not be delivered. The next turn sends it. The sink gets 5 once |
| `stale-read-serial` | Two receives each read a balance of 1, wait, then pay. In a `serial` actor only one pays |
| `stale-read-concurrent` | The same code in an ordinary actor may pay twice. This is a bug in the program, not the backend |
| `await-commits` | A `serial` actor moves 10 in two halves with an `await` between, and fails after the first. Every [`await` commits](https://github.com/atto-lang/atto-spec/blob/main/proposals/await-commit-boundary-v1.md), so the first half stays |
| `await-already-done` | The same, but the awaited work has already finished. The `await` commits all the same. Otherwise timing would decide what a failure undoes |

`node run.mjs COMMAND [ARG...]` runs `COMMAND ARG... FILE` for each program and
compares what it prints with the results allowed in `manifest.json`. `COMMAND`
must compile the file and run it. No backend runs in this repository's CI.

## Results

2026-12-31, local development builds that include unmerged work, macOS on Apple
silicon:

| | Cranelift | .NET (CoreCLR) |
|---|---|---|
| `failed-turn-send` | Passes. An earlier build the same day delivered 5 twice | Same |
| `stale-read-serial` | paid 1, paid 1 | paid 1, paid 1 |
| `stale-read-concurrent` | paid 1, paid 2 | paid 1, paid 2 |
| `await-commits` | total 10, total 0: the first half stays | total 10, total 0 |
| `await-already-done` | **Fails:** total 10, total 10 | **Fails:** total 10, total 10 |

LLVM, Java and the other backends were not run.

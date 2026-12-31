# Actor initialization conformance

These fixtures target the proposed integer profile of [grouped actor spawn](../../language/actor-spawn-options-v1.md). The source uses the current Java field and spawn syntax to isolate startup behavior. Explicit supervisor selection, sealed state lowering and other backends require separate verification.

| Input | Test procedure | Expected result |
| --- | --- | --- |
| `snapshot.atto` | Execute unchanged. The caller changes its local step between spawns. | Standard output equals `42\|49` with no newline. |
| `reject.tsv` | For each independent row, replace all literal occurrences of column 1 in the original snapshot with column 2. Split on tabs, preserving empty fields. Require at least one substitution. | Parsing or checking fails with the diagnostic substring in column 3 before any execution. |
| `restart.atto` | Link Counter as a permanent child under a one-for-one supervisor. Set seed to 40, then mutate the caller's input map to 99 before starting. Send 4, then 0 to trigger division by zero. Wait for a different ready child and send 2. | First reply 44, second incarnation replies 42. Never reuse failed mutable state or reread caller data. |

Additional cases derived from `snapshot.atto` follow.

- Replace `define actor` with `define isoactor`. Require identical output.
- Wrap the assignment to `self.count` in `if data.step != 2; do ... fi` so the first worker leaves its required field uninitialized. The first READY must fail. No successful DATA result may escape from that worker.
- Add `fnc mark(int n): int { stdio.stdout.write(n); return n; }` at file scope. In the first spawn only, replace `step = step; seed = 40;` with `step = mark(step); seed = mark(40);`. Require `24042|49`, proving source order and exactly one evaluation.

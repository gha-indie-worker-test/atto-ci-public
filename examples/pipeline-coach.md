# Functional pipeline coach

From the repository root, use trusted sibling checkouts of atto-spec
(c1fca7bdcb23fff761af2597699c11b756dfa809) and atto-source.js
(92686db88d45619940068456142fb9277c4851c2). Requires Python 3, Node and Rust.

```sh
cargo build --locked
python3 -B examples/test_pipeline_coach.py
python3 examples/pipeline_coach.py target/debug/atto-tooling-mcp ../atto-spec ../atto-source.js <<'INPUT'
"fnc triple(int x): int -> x * 3; fnc subtract(int x, int delta): int -> x - delta; pub fnc main(): int -> subtract(3) <| 15 |> triple;"
"fnc triple(int x): int -> x * 3; fnc subtract(int x, int delta): int -> x - delta; pub fnc main(): int -> subtract(3) <| (15 |> triple);"
INPUT
```

The client builds a single-rule index from Git and calls the existing read-only
Rust MCP server. An external agent reads the first JSON line for the pinned
rule and supplies one JSON string of Atto source per line. Read each report
before sending a revised candidate. The example replays a fixed correction.
The client has no embedded model, credential handling or network requirement.

Expect E_MIXED_PIPE then check_passed. Exit 0 means only that the experimental
JS functional subset accepted the last input. The client never executes
candidate code. Exit 1 means three rejections, 2 means inconclusive or invalid
input. The caller controls wall time while waiting for input. Use a trusted
toolchain and an isolated worker for untrusted inputs. Checkout cleanliness
is a drift check, not authentication. See atto-platform-conformance for
independent guest execution of fixed, reviewed fixtures.

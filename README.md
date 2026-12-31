# Atto tooling over MCP stdio

Serves two kinds of tools over MCP stdio: exact lookups in an evidence index, and the AttoLang reference borrow checker. Start it with either or both.

## Evidence lookup

The server loads a fixed JSON fact index at startup and answers exact ID queries with source evidence.

## Input

Pass a JSON object mapping fact IDs to evidence strings. The server speaks newline-delimited JSON-RPC on stdin and stdout and supports MCP 2025-11-25 initialization, ping, tools/list and tools/call.

## Run

```sh
cargo run --locked -- examples/facts.json < examples/input.txt
```

Expected stdout:

```text
{"id":1,"jsonrpc":"2.0","result":{"capabilities":{"tools":{}},"protocolVersion":"2025-11-25","serverInfo":{"name":"atto-tooling-mcp","version":"0.1.0"}}}
{"id":2,"jsonrpc":"2.0","result":{"content":[{"text":"src/main.atto:4 public function","type":"text"}],"isError":false}}
```

Run the tests with `cargo test --locked`.

## Borrow checker

```sh
cargo install --locked --git https://github.com/atto-lang/atto-borrow-checker.rs atto-borrow-check
atto-tooling-mcp --borrow-checker "$(command -v atto-borrow-check)" --borrow-db runs.db
```

`--borrow-db` is optional. It records each check in a SQLite file, which `atto-borrow-check serve --db runs.db` shows as a dashboard. An evidence index can be given as well: `atto-tooling-mcp FACTS.json --borrow-checker PATH`.

| Tool | Input | Answer |
| --- | --- | --- |
| `check_borrow_source` | `source`, optional `path` and `allow_legacy_syntax` | Findings from the rules that one file is enough to decide |
| `verify_borrow_mir` | `mir`, one `atto-borrow-mir-v1` document | The reference verdict on one exported function |
| `explain_borrow_code` | `code`, such as `E_MOVED` | The reason, an example and the atto-spec document, where known |
| `list_borrow_runs` | optional `limit` | Recorded runs, newest first. Offered only with `--borrow-db` |

A check returns at most 200 findings per file. `omittedFindings` counts the rest, and the summary totals cover all of them. Findings are a normal answer. `isError` is true only when the checker could not answer. A clean `check_borrow_source` does not prove a program safe, and each Atto compiler still does its own borrow checking.

The server runs the program that you name and passes it text on standard input. A client cannot choose the program, its options or a file to open; `path` is only a name shown in findings. The server does not start if the program is missing or is not a v1 checker. Each call is limited to 20 seconds and 8 MiB of output.

## Current scope

Indexes are local, fixed at startup and read-only. The borrow checker runs once per call and keeps no state except the optional history. Index generation, coverage adapters and HTTP transport are future work. See the [MCP stdio specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

## Input limits

File inputs must be regular files and are limited to 1 MiB per file. Each JSON-RPC input record is limited to 64 KiB, or to 4 MiB when the borrow checker is on.

Fact IDs must be unique after JSON string decoding. Duplicate IDs (including escaped aliases) reject the entire input before a session is served. Tool access requires successful initialization followed by a valid initialized notification; malformed or early notifications cannot authorize tool access. The optional notification metadata must be an object. The bounded lifecycle reference is runnable with `python3 formal/session_model.py`; it is not a proof of Rust execution or transport authentication.

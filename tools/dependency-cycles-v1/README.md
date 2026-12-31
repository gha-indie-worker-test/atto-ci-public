# Dependency cycle oracle

Run `cargo run --locked --manifest-path tools/dependency-cycles-v1/Cargo.toml -- /path/to/atto` from the repository root with a trusted build of atto-lang/atto-cli#85.

The runner invokes dependency-check in both edge orders for each of 71 cases. It checks exact codes, process status, JSON output, graph preservation, closed witnesses and non-authorization. The oracle is host-only and cannot establish backend guest behavior, runtime upgrade safety or language parity. See atto-lang/atto-spec#937 for the intended contract.

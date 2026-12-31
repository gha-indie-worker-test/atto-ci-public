# Hosted HTTP byte and pool conformance fixture

Proposed contract: atto-spec `language/hosted-http-byte-pool-v1.md`.

Compile the actual `actor-client.atto` via the backend under test, then run
`python3 -B replay.py --backend llvm|cranelift|net --carriers 1|4 GUEST` with
the compiled executable. The script adds the grants and the carrier setting,
and requires an orderly exit after SIGTERM: 0, or 143 from the .NET host.

This independent origin sends chunked binary data and repeated headers.
The source checks ordered values, a rejected second body extraction,
repeat-safe close, maximum-size pulls, one physical pooled connection with
a waiting actor, idle expiry, and no outbound connection without authority.
The fixture is a target until actual compiled native execution is recorded.

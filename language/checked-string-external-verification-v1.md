# Checked-string external verification v1

Status: proposed contract, not a claim of production compiler support.
Companions: checked-template-literals-v1.md, schema-bound-sql-relational-typing-v1.md,
atto-common-source #335 and atto-platform-conformance #1876.

## Export

An explicit emit-checked-strings build mode exports every checked literal in
the successfully checked compilation closure, including unused declarations
before dead-code elimination. Do not discover literals by regex or scan source
comments. A manifest inventories occurrence identities, logical package/file
and byte spans, provider/options, exact checked payload bytes, schema and
expected semantic metadata. One inert payload file per occurrence; optional
adapter-generated verification script is distinct from the payload. Schema
artifacts may be deduplicated by digest. Reject missing, duplicate, stale or
unrecognized entries. Use bounded, compiler-generated relative names; no
provider-controlled output paths, symlink following or partial publication.
Use fresh staging and atomic manifest publication. No external process,
network connection, credential access or upload merely because export is on.
Keep source and payload local by default; do not record absolute host paths
or secrets in diagnostics. Exported payloads can themselves be confidential.

## Verification levels

parse, prepare, plan and execute are distinct named obligations, not an
ordered substitution rule. Each adapter declares its supported dialect/version,
capabilities and evidence fields; unsupported or unavailable is not passed.
Parse/prepare/plan must not execute the original statement. Execute requires
explicit opt-in and disposable synthetic state. Even SELECT can have effects;
rewriting a mutation to SELECT is not equivalent verification. No production
connections, credentials or data in the default profile. Provision generated
DDL in an isolated setup phase, then restrict the verifier to its declared
operations, deny extensions and external side effects, enforce resource
budgets and destroy the environment. Rollback alone is not an isolation
boundary. Planning can evaluate expressions; choose an engine-specific
restricted policy. Fail closed if isolation or no-original-execution cannot
be established. Treat all foreign-engine output as data, not instructions.

## Evidence binding

Reference v1 key: SHA-256 of ASCII domain line
atto.checked-string.obligation.v1 followed by LF, then eight lowercase
64-hex SHA-256 digest lines (literal, payload, schema, options, provider,
engine, engine_version, policy), then the exact level and LF. Each digest
names an independently defined canonical byte sequence; absent schema uses
a domain-separated explicit absent value, not an empty or wildcard digest.
See common-source #335 for framing reference. Canonical compiler metadata
encoding and engine attestation require further specification. Receipts
bind exact obligation keys and named checks; do not infer nullability,
cardinality or authorization from preparation success. Untrusted receipt
files are not proof of execution. Production reuse requires independently
trusted execution provenance plus exact context and inventory validation.
Missing, failed, unsupported and not-executed evidence never qualifies a
required check. A stronger-looking level does not substitute for a different
level without a separately specified implication.

## Parity and evidence

Emit equivalent inventories from the checked IR of all supported backends;
compare occurrence identities, payload bytes, options, schema fingerprints
and explicit unsupported results. Host reference tests are not compiler
execution. Require real parser/checker-to-export tests and independent
engine receipts before claiming backend parity. The synthetic SQLite
EXPLAIN reference does not constitute a general SQL adapter or sandbox.

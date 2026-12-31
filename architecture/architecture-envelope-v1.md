# Architecture identity envelope v1 (experimental)

The graph projection `normalize_ir` is unchanged. An identity-bearing envelope has exact keys `version: 1`, `architecture_id`, `graph`, in that canonical output order. The identity is a resolved stable external ID, not the raw source spelling, and uses the same ASCII ID grammar as the graph. Compiler symbol-to-ID mapping, including Unicode source names, remains a separate unratified extraction obligation. `arch` and `architecture` resolve to the same ID; two distinct empty declarations must not collapse into one architecture. No parser support is claimed.

The reference byte encoding is compact UTF-8 JSON, using normalized graph key order and ASCII-sorted component and edge arrays. All current string domains are ASCII. The SHA-256 fingerprint hashes the ASCII domain `atto-arch-envelope-v1` followed by a single zero byte, followed by the canonical JSON bytes, with no trailing newline. Fingerprints identify reference content, not authenticated compiler extraction or deployment authority. Incomplete graphs are still fingerprintable but cannot be certified for apply.

Golden canonical bytes:

```json
{"version":1,"architecture_id":"Commerce.Empty","graph":{"version":1,"complete":true,"components":[],"edges":[]}}
```

SHA-256: `dc7081a239a2c04e163534f223586bade15f1032b788fdb3f79470150b0b7cdf`.

Reference Node suite passed 17 checks; independently replayed golden digest with Python hashlib and Java MessageDigest locally. This is host-level evidence, not Atto compiler parity. The envelope and fingerprint encoding remain proposals until ratified; consumers of the graph projection are unchanged.

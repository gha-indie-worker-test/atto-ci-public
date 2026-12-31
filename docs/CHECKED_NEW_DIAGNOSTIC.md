# Checked-new partial diagnostic conformance

This is an independent check of the Rust producer's diagnostic envelope after
atto-source.rs #1469. It verifies exact source and guest hashes, strict JSON
shape and duplicate keys, site and edge bounds, opaque node identity
uniqueness, endpoint integrity, allowed positive boundary masks, and the
observed holder-to-referent closure. It does not recompute compiler-issued
opaque IDs or validate semantic extraction, source/compiler/config/target
provenance, authenticated admission, ownership, or storage placement.

The checker supports exactly this partial Rust diagnostic profile. UNKNOWN
is mandatory on all nodes, including isolated nodes. Missing or empty
observations cannot qualify a complete graph. This is not the proposed
canonical atto-escape-facts-v1 stream or an AttoIndex ingestion path.

Run the tests:
```sh
python3 tests/test_checked_new_diagnostic.py
python3 -O tests/test_checked_new_diagnostic.py
```

Use exact compiler outputs:
```sh
attoc --escape-new-seed-v1 main.atto src/main.atto > receipt.json
attoc main.atto -o guest.wasm
python3 bin/verify_checked_new_diagnostic.py --receipt receipt.json --source main.atto --guest guest.wasm --unit src/main.atto
```

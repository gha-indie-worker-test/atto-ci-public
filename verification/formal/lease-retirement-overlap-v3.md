# Overlapping incarnation lease induction v3 (candidate)
Two distinct fixed incarnation identities, one reusable ticket slot each,
positive symbolic reservation sizes, and an exact aggregate charge ledger.
The nine safety queries must be UNSAT; four controls must be SAT.
The model assumes serialized linearization and no other outstanding
physical owners. It does not model concurrent execution, actual allocator
failure, creation of additional incarnations, integer overflow of a
machine-sized aggregate ledger, or real opaque capability authentication.
Run both v2 and v3 with node verification/formal/check-lease-retirement.mjs
using Z3 on PATH. The checker requires exact proof blobs and full ordered
solver transcripts. Backend execution remains NOT_EXECUTED.

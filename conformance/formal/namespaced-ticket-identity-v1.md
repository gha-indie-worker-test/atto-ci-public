# Namespaced primitive reservation ticket identity

Java and .NET encode each primitive ticket as concat(process-wide 24-bit ledger namespace, per-ledger 40-bit sequence). Namespace zero is invalid. Sequence zero and the all-ones sequence are reserved; successful sequences are in [1, 2^40-2]. Both namespace and per-ledger sequence allocation fail closed before wrap.

Five QF_BV safety queries prove tickets cannot be zero or UINT64_MAX, distinct namespace/sequence pairs cannot collide, order is strict within a namespace, and namespace zero is invalid. Three SAT controls cover distinct namespaces, the final usable sequence, and the largest namespace. A separate BigInt oracle checks 25 concrete pairs and pairwise identity.

Assumptions: every ledger receives exactly one unique namespace from the process-wide atomic allocator; per-ledger issuance is serialized. This does not prove uniqueness across separate processes or persistence, physical reclamation, or concurrent allocation beyond the atomic namespace primitive.

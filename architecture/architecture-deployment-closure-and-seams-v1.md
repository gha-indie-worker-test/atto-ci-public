# Deployment build closure and protocol seam review

Status: mathematical proof arguments, not Lean-checked theorems or compiler/runtime refinement. Companion to atto-deploy#1, atto-arch-verifier#1 and existing graph identity/closed-cut models. The checked implementations are host references.

## Build closure

Let V be a finite set of stable deployment unit IDs, B a complete directed build dependency relation (consumer, dependency), and S a correct set of changed build seeds. Define F(X) = S union {u in V : there exists v in X with (u,v) in B}. A worklist starts with S; enqueue each previously unseen reverse neighbor once.

Invariant: each queued or visited node has a finite path along B to a seed (allow length zero). Initially this holds by definition of S; extending a path by a reverse-neighbor edge preserves it. Each node is added at most once, so the loop terminates after at most |V| removals. At termination the set contains S and is closed under reverse neighbors. Every closed superset of S contains every addition by induction on enqueue order. Hence the result is the least closed superset of S, and equivalently the set of nodes with a path to S. This is minimal with respect to this abstract build relation and seed set, not a guarantee of minimal safe production redeployment. On graph changes the current planner conservatively seeds all remaining units.

## Communication seam review

Let E0 and E1 be old/new directed communication edges, and C be the set of component identities added, removed, or with changed contract fingerprints. Mark a remaining identity for protocol review iff it is in C, is incident to an edge in E0 union E1 whose endpoint is in C, or is incident to an edge in the symmetric difference E0 xor E1.

For each edge in the union with a changed endpoint, both endpoints are marked by construction if they still exist. For each added or removed edge, each surviving endpoint is marked by the symmetric-difference rule. Conversely an unchanged identity outside these incidence sets is not marked by these rules. This is an exact incidence test over the supplied graph; it does not prove that the actual wire contract is compatible. Contract review is distinct from rebuild; remote edges do not propagate build closure. Unknown graph extraction or incompatible protocol negotiation blocks certified apply.

## Reachability and mediation certificates

A positive certificate is a nonempty sequence of vertices from source to target whose consecutive pairs are communication edges. Its edges directly witness a path. A negative certificate is a finite closed vertex set containing source and excluding target. Induction on path length excludes any path to target, as in the existing closed-cut model. To prove required mediation through an intermediate vertex m, check a positive path in the original graph and a negative cut in the graph with m and all incident edges removed. The original graph must be validated before projection: deletion must not hide invalid architecture constraints. Certificates bind to the supplied graph and queried endpoints, not actual runtime authorization or extraction completeness.

## Executed implementation-linked bounded tests

- atto-deploy#1 tested source blob 1dc0c6cf5d1de5fd8704a8df1769c3e169c1d84e and test blob 1fb7f82abd05526beacb7714e8d235add350d784, local Node: 67093 assertions, including all 65536 four-node loop-free directed build graphs / seed combinations and 1536 per-node communication review assertions.
- atto-arch-verifier#1 tested existing verifier blob 63e1e200d0fd88ab570f602fd8ae5ff16e4a9915, new evidence blob 2a5d03022089de36dbb862951c820b97cd467e54 and test blob 36cd7b638154f89a9c0a30c6b2452c6f749da145, local Node: 32778 assertions, independent closure oracle and negative certificate mutations.

These bounded tests are not the general proofs above, nor are the proof arguments machine checked. Exact source graph extraction, authentic fingerprints, mixed-version protocol semantics, deployed inventory, guest execution and provider enforcement require independent evidence.

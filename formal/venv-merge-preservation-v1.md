# Abstract three-way path preservation

Executed locally using Z3 4.13.3.0 through a C++ driver that checks the entire output: seven UNSAT safety obligations and three SAT reachability controls. SHA-256 d9fff7f908d5fcc86ceff33010c4643f5917e25265ccf222e98234a72ab7f23d. Git blob 057e6e5ac1901a5dcc723cb725b207fc6612380e.

The per-path abstract rule preserves independent edits and deletions, accepts identical concurrent edits, and rejects divergent concurrent edits (including edit versus deletion). A path token denotes the complete mode/type/blob tuple and zero denotes absence. No claim about hash collisions, path collisions, renames, file/directory conflicts, semantic resolution of divergent edits or actual Git implementation correctness. The integration procedure is deliberately stricter about branch-side deletion; this model does not grant automatic authority to resolve it. Full tree equality and exact-head CI are separate evidence. No production qualification cells change.

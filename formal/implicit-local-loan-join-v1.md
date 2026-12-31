# Implicit local loan control-flow join v1

This supplements the sequential model and existing AllPathLoanMeet/CyclicLoanMeet bitset proofs: the new obligation distinguishes original allocation identity and possible outstanding loans from definitely live owners. A joined fixed typed read requires the same non-absent root on every predecessor. Owner mutation or movement requires definite ownership and absence of conflicting loans on **every** predecessor. Parent release requires no child on any predecessor.

Execute `node formal/implicit-local-loan-join-v1.mjs`. Independent path oracle checks all pairs/triples of twelve concrete states, including ambiguous roots and absent loans. Expected: 144 pairs, 1728 triples, 14976 decisions, 664 admitted, 14312 rejected, five unsafe rule variants detected. Join is associative, commutative and idempotent in this model.

This is a bounded abstract model (two roots, two slots, sequential readonly loans); it does not extract actual compiler CFGs, prove loop transfer or reachability, dynamic generations, runtime cleanup, concurrency or suspension. No backend parity promotion.
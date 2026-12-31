# Physical promotion reservation candidate

For equal-size copying promotion, reserve destination bytes before copying and retain the source charge until copy success or rollback. P includes existing physical charges and T other reservations; require B <= M-P and B <= P-T. Peak P+B is independently bounded; release source only after successful copy and actual reclaim, or release destination on rollback. Model assumes serialized operations, correct authorization, equal physical charges and immediate actual reclaim at terminal transition. It does not prove allocation identity, concurrent execution, fragmentation, allocator rollback, or real backend behavior.

Executed bounded abstract enumeration in JS: {"total":65892,"admitted":3432,"denied":62460,"committed":1716,"rolledBack":1716}; zero mismatches. SMT expected seven UNSAT and two SAT; not executed locally. Hosted CI pending. All backend implementation statuses NOT_EXECUTED.

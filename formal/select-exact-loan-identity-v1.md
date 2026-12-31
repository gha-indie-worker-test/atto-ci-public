# Physical wake loan identity refinement

MODEL_ONLY. Complements the unified gate arithmetic in #823: two distinct physical loans in one generation, each represented by a unique receipt ID and liveness bit. Exact release consumes at most one live receipt; aggregate debt decreases if and only if that receipt is accepted. A replay cannot consume another outstanding pin. Stale generations and unissued receipts are inert.

The model assumes immutable issuance, unique non-reused IDs within a generation, atomic transitions and authenticated receipt provenance. It does not establish C11 atomic orders, scheduler ticket authenticity, ID exhaustion, liveness or the native implementation. Three SAT controls demonstrate what aggregate counts alone fail to exclude. Expected solver transcript: five UNSAT then three SAT.

# Reclamation verification extension (draft)

Status: NOT_EXECUTED. Extends #2324; no new runtime API approved.

Compare hazard protection, epoch reclamation and read-copy-update against existing ownership and reclamation mechanisms. Shared domains require explicit authorization; isolated actors never share guest backing.

Required cases:
- Reader protection prevents reclamation until release.
- Retirement is distinct from destruction; destruction occurs once.
- Stalled readers delay reclamation; bounded memory requires explicit admission/backpressure.
- Cancellation and actor termination release protection only after access has ceased.
- Reused addresses cannot validate stale identity.
- RCU grace periods cover all relevant preexisting readers.
- Epoch rollover cannot silently validate stale guards.
- Unsupported atomic widths or progress guarantees diagnose explicitly.

Evidence: bounded model with negative controls, independent guest fixtures, sanitizer stress where supported, exact compiler SHA and target. Bounded exploration is not a universal liveness proof.

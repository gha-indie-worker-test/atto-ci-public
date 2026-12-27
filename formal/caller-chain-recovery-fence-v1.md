# Caller-chain recovery admission fence v1

Source-free abstract two-phase fence for one failure propagating toward a
logical Task/actor boundary, with 1–8 potential caller catch sites and a
bounded inventory of cleanup acknowledgements. A normal throw cannot enter
recovery before all caller catch decisions have declined. Raise bypasses
catch search; a matching catch suppresses recovery. Pending cleanup blocks
routing, and panic, cancellation, host fatal or a fatal cleanup outcome
cannot enter recovery. Acknowledgement is trusted; no scheduling fairness
or physical cleanup proof. The model separates admission from catch-body
execution and does not specify relative catch-body/finally ordering or
ordinary cleanup-failure suppression. It is not a proof of arbitrary
language programs, typed Error identity, effect classification, capture
lifetime, physical stack placement, or backend implementation.

The SMT model proves inductive validity, bounded progress on admitted
operations, terminal stuttering and recovery admission constraints, with
six reachability/weakening controls. The JS reference enumerates caller
catch masks and fatal positions, checks an independent oracle, and detects
three deliberate mutations. Backend execution evidence is not promoted.

# Candidate trusted-host proxy receipt history reference

Recovered from Java #2411, #2420, and merged #2429. The portable model is byte-identical to Java Git blob 347f225e44a468ab5b61e3e3efea010d6dfd42a8. It models only the proposed Java/Forge receipt-stage gate, not the complete typed unary reply protocol, production transport, authentication, durability provider, actor scheduler, or compiled guest.

The reference exhausts 19 invariant states, 2052 transitions, 110808 three-call input histories and 664848 serializations. All nine positive identity fields are checked, including protocol, tenant, caller/target incarnations, association, placement, message and attempt. A null/invalid receipt is rejected; backends without a null representation should use an unrepresentable/malformed receipt test at their API boundary. Use the positive signed-64 common subset of identity numbers until the wire-width contract is settled.

## Important semantic distinction

The existing Rust host-only `tools/proxy_actor_ack_v1.rs` ledger (blob 60b7fb1e0f96664c9188d7095ce335dd17f7d960 at inspection) permits a destination ACK after a nonterminal transport-loss uncertainty flag. The candidate Java/Forge gate instead treats an explicit terminal INDETERMINATE outcome as absorbing. These may be different protocol layers, but are not interchangeable; do not silently equate network loss with terminal settlement or mark them as parity. Likewise the ledger and receipt gate use different identity and failure admission shapes. Resolve these distinctions in the protocol contract before applying backend adapters.

Model-only evidence from public Java tree fefcb86c97036af82cfc9275ff4d4df295fbd4b3: https://github.com/scintilla-run/atto-ci/actions/runs/46981607354/job/143823921462. All six mutant controls detected. This does not establish arbitrary concurrency or implementation refinement. Existing guest conformance statuses are unchanged.

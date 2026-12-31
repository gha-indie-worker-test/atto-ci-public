# Concurrent refund observation receipts v1

The caller supplies independently expected backend/head/tree/adapter digest
and scenario identity. The receipt records six ordered invocation/response
events for three fixed operations, plus the final ledger. Input is compact
canonical JSON (JSON.stringify round trip), bounded to 8192 code units.
No partial histories, duplicate keys, unrecognized fields, scope promotion,
or mismatched expected identity are permitted.

Cases: duplicate-peer (A,A,B), duplicate-read (A,A,read), peer-read
(A,B,read). Initial already-scrubbed reservations A=2, B=3, process=5.
Read denotes one atomic aggregate snapshot, not separate property getters.
Each receipt has a fixed operation ID 0,1,2. Invocation and return positions
represent an externally recorded total event order, not unsynchronized clocks.
An adapter must record real observed results, never substitute reference outputs.

The checker only establishes abstract history compatibility. It does not
authenticate the adapter, its event timestamps, code execution, or compiler
parity. The test projects all 20,160 modeled schedules from the existing
linearizability oracle (not distinct observed runtime histories); 11,616
accepted, 8,544 denied, plus 26 malformed-input controls.
Existing #886 proxy ordering and #910 allocation proofs are complementary,
not replaced. All backend execution remains NOT_EXECUTED.

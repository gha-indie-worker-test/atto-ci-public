# Checked atomic i64 SC reference

An implementation-independent *obligation interface*, with the current threshold-guard candidate transcribed from Forge. Exact shared model and replay blobs from Forge #892. This reference supplements [the memory and atomic policy](core-memory-atomic-policy-v1.md); it does not change guest semantics or any backend evidence status.

The reference uses signed 65-bit widened arithmetic as an exact oracle for all signed 64-bit operand pairs. Ten UNSAT obligations cover guard equivalence, defined threshold computation, exact accepted results, successful CAS refinement and overflow observations. Five SAT checks are feasibility or counterexample witnesses. Overflow can linearize at the observing load or failed CAS, not necessarily the response; this distinction must be respected by a backend mapping.

Run `python3 formal/replay_checked_atomic_refinement.py` and again with `python3 -O` using Z3. A malformed transcript, unknown, timeout or missing witness must fail.

## Evidence scope
The shared model proves its stated SC arithmetic transition lemmas, not a compiler, native library, weak-memory execution, lock-free progress, or guest authority. Forge #897 adds actual bounded host-history tests; other backends must bind their own implementation or emitted code and execute positive/negative receipts. No guest or native-AOT conformance status is promoted by this port. For weak ordering, publication and happens-before require separate models and implementation evidence.

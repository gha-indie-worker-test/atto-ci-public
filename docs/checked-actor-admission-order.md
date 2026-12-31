# Checked accumulator admission-order oracle

The compiler guest fixture in atto-source.js #1157 offers two distinct producer messages with deltas +2 and -2 to an accumulator initialized to i64::MAX-1. A positive-first FIFO admission can panic on the intermediate addition even though the mathematical sum is unchanged; negative-first can safely deliver both. A zero-initialized comparison fixture drains either order.

This QF_LIA model treats each handler addition as mathematical integer addition followed by the signed i64 range test. Seven UNSAT obligations cover successful-order conservation, exact upper/lower intermediate bounds, both orders from zero for arbitrary positive representable delta, and the exact fixture boundary and expected outputs. Three SAT controls expose invalid commutativity/unchecked-intermediate assumptions. This proves the abstract arithmetic relation only. It does not prove compiler emission, runtime scheduling, producer authority, or concurrent memory ordering. The actual compiled guest tests are separate execution evidence.

Run `bash formal/check-checked-actor-admission-order.sh` with Z3.

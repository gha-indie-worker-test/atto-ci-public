# 64-bit SPSC modular counters

Extends the u32 symbolic model to all representable nonzero 64-bit power-of-two capacities. Exact local libZ3 4.13.3.0 returned eight UNSAT and three SAT in order. Arithmetic only: assumes valid occupancy and atomic abstract updates; not allocation, acquire/release ordering, stale snapshots, ISR behavior, implementation refinement or compiled guest proof. Existing u32 proof gates are retained.

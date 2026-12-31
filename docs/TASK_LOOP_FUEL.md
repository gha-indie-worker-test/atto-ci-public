# Task loop fuel arithmetic
The Wasm task dispatcher resets its i32 fuel to 4096 and decrements before
taking a budgeted back edge. Five UNSAT obligations and three SAT controls
check range, progress, and the last edge. Replace decrement by identity as a
negative control. This is not a CFG coverage proof: ordinary task loops
under blocks/if are now flattened by the Rust candidate, but synchronous
callees, opaque iterator or critical scopes, host calls and physical WCET
remain outside this model.

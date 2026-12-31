// Bounded abstract cancellation/commit state machine; no compiler refinement claim.
function verify(mode = "correct") {
  const start = { pc: 0, generation: 1, phase: "active", a: 0, b: 0 };
  const queue = [start], seen = new Set([JSON.stringify(start)]);
  let edges = 0, violations = 0;
  const events = ["stageA", "stageB", "cancel", "revoke", "commit", "arithmeticFail", "observe"];
  for (let i = 0; i < queue.length; i++) {
    const s = queue[i];
    for (const event of events) {
      const n = { ...s };
      if (event === "revoke") n.generation = 2;
      if (s.phase === "active") {
        if (event === "stageA" && s.pc === 0) {
          n.pc = 1;
          if (mode === "publish-early") n.a = 1;
        }
        if (event === "stageB" && s.pc === 1) n.pc = 2;
        if (event === "cancel" || event === "arithmeticFail") n.phase = "aborted";
        if (event === "commit" && s.pc === 2) {
          if (s.generation === 1 || mode === "ignore-generation") {
            n.phase = "committed"; n.a = 1; n.b = 2;
          } else n.phase = "aborted";
        }
      } else if (event === "cancel" && s.phase === "committed" && mode === "rollback-after-commit") {
        n.phase = "aborted"; n.a = 0; n.b = 0;
      }
      edges++;
      const expected = n.phase === "committed" ? [1, 2] : [0, 0];
      const valid = n.a === expected[0] && n.b === expected[1]
        && !(s.phase !== "committed" && n.phase === "committed" && s.generation !== 1)
        && !(s.phase !== "active" && n.phase !== s.phase)
        && !(n.phase === "committed" && n.pc !== 2);
      if (!valid) { violations++; continue; }
      const key = JSON.stringify(n);
      if (!seen.has(key)) { seen.add(key); queue.push(n); }
    }
  }
  return { mode, states: queue.length, edges, violations };
}
const results = ["correct", "publish-early", "ignore-generation", "rollback-after-commit"].map(verify);
console.log(JSON.stringify(results));
if (results[0].violations !== 0 || results.slice(1).some(r => r.violations === 0)) throw Error("verification failed");

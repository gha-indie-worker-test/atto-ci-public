// Abstract finite lock model; no compiler, scheduler, fairness or external-wait proof.
import test from 'node:test';
import assert from 'node:assert/strict';

function explore(tasks, ranks, mode = 'strict') {
  const init = { owner: ranks.map(() => -1), wait: Array(tasks).fill(-1) };
  const key = s => JSON.stringify(s);
  const queue = [{ s: init, trace: [] }];
  const seen = new Set([key(init)]);
  let edges = 0, rankViolations = 0;
  for (let i = 0; i < queue.length; i++) {
    const { s, trace } = queue[i];
    const next = (label, owner, wait) => {
      const state = { owner, wait };
      edges++;
      const k = key(state);
      if (!seen.has(k)) {
        seen.add(k);
        queue.push({ s: state, trace: [...trace, label] });
      }
    };
    // Independent graph traversal, not a check of the admission predicate.
    for (let start = 0; start < tasks; start++) {
      const visited = new Set();
      let t = start;
      while (t >= 0 && s.wait[t] >= 0) {
        if (visited.has(t)) return { states: seen.size, edges, rankViolations, cycle: trace };
        visited.add(t);
        t = s.owner[s.wait[t]];
      }
    }
    for (let t = 0; t < tasks; t++) {
      const w = s.wait[t];
      const held = s.owner.map((owner, l) => owner === t ? l : -1).filter(l => l >= 0);
      if (w >= 0) {
        if (held.some(l => ranks[l] >= ranks[w])) rankViolations++;
        if (s.owner[w] < 0) {
          const owner = [...s.owner], wait = [...s.wait];
          owner[w] = t; wait[t] = -1;
          next(`grant ${t}:${w}`, owner, wait);
        }
        const wait = [...s.wait]; wait[t] = -1;
        next(`cancel ${t}:${w}`, [...s.owner], wait);
        continue;
      }
      for (const l of held) {
        const owner = [...s.owner]; owner[l] = -1;
        next(`release ${t}:${l}`, owner, [...s.wait]);
      }
      for (let l = 0; l < ranks.length; l++) {
        if (s.owner[l] === t) continue;
        const admitted = mode === 'unordered' || held.every(h =>
          mode === 'nonstrict' ? ranks[h] <= ranks[l] : ranks[h] < ranks[l]);
        if (!admitted) continue;
        const owner = [...s.owner], wait = [...s.wait];
        if (owner[l] < 0) owner[l] = t; else wait[t] = l;
        next(`request ${t}:${l}`, owner, wait);
      }
    }
  }
  return { states: seen.size, edges, rankViolations, cycle: null };
}

test('strict ranking excludes wait cycles in multi-task reference models', () => {
  const cases = [[2,[0,1,2],115,452],[2,[0,0,1],77,288],
    [3,[0,1,2],988,5472],[3,[0,0,1],655,3546],
    [4,[0,1,2],6911,49240],[4,[0,0,1],4579,32216]];
  for (const [tasks, ranks, states, edges] of cases) {
    const r = explore(tasks, ranks);
    assert.equal(r.cycle, null);
    assert.equal(r.rankViolations, 0);
    assert.deepEqual([r.states, r.edges], [states, edges]);
    console.log(`RANKED_LOCK_MODEL_PASS tasks=${tasks} ranks=${ranks.join(',')} states=${r.states} edges=${r.edges}`);
  }
});

test('actual transition mutants produce a reachable wait cycle', () => {
  for (const [mode, ranks] of [['unordered',[0,1,2]],['nonstrict',[0,0,1]]]) {
    const r = explore(3, ranks, mode);
    assert.ok(r.cycle && r.cycle.length > 0, mode);
    console.log(`RANKED_LOCK_MUTANT_DETECTED mode=${mode} trace=${JSON.stringify(r.cycle)}`);
  }
});

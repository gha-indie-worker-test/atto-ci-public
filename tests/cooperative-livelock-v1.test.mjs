import assert from 'node:assert/strict';
import test from 'node:test';

// Each row describes a complete successor set for a bounded protocol model.
// Progress is a semantic event (e.g. a message committed or operation retired).
// Scheduling, retries, and rt cooperate can be runnable without making progress.
function findLivelock(states, entry) {
  const reachable = (root, branch) => {
    const visited = new Set([root]);
    for (const state of visited)
      for (const edge of branch(states[state].edges)) visited.add(edge.to);
    return visited;
  };
  for (const root of reachable(entry, edges => edges)) {
    const candidate = [...reachable(root, edges => edges.filter(edge => !edge.progress))];
    const cycle = candidate.filter(state =>
      reachable(state, edges => edges.filter(edge => !edge.progress)).has(root));
    const members = new Set(cycle);
    if (cycle.every(state => {
      const { runnable, external, edges } = states[state];
      return runnable && !external && edges.length &&
        edges.every(edge => !edge.progress && members.has(edge.to));
    })) return cycle.sort((a, b) => a - b);
  }
  return null;
}

const step = (to, progress = false) => ({ to, progress });
const state = (edges, { runnable = true, external = false } = {}) => ({ edges, runnable, external });

test('livelock requires a reachable, closed, runnable class without progress', () => {
  assert.deepEqual(findLivelock([
    state([step(1, true)]), state([step(2)]), state([step(1)]),
  ], 0), [1, 2]);
  assert.deepEqual(findLivelock([state([step(0)])], 0), [0]);
  for (const states of [
    [state([])], // dead end
    [state([step(0)], { runnable: false })], // parked
    [state([step(0)], { external: true })], // independent completion
    [state([step(0, true)])], // work completes even if the model state repeats
    [state([step(0), step(1)]), state([])], // spinning may stop
    [state([step(0), step(1, true)]), state([])], // possible productive branch
    [state([]), state([step(1)])], // unreachable cycle
  ]) assert.equal(findLivelock(states, 0), null);
});

test('exhaustive two-state classifications agree with an independent case split', () => {
  for (let graph = 0; graph < 81; graph++) {
    const edges = [[], []];
    let digits = graph;
    for (let from = 0; from < 2; from++)
      for (let to = 0; to < 2; to++) {
        const digit = digits % 3;
        digits = Math.floor(digits / 3);
        if (digit) edges[from].push(step(to, digit === 2));
      }
    for (let open = 0; open < 4; open++) {
      const states = edges.map((row, i) => state(row, { external: Boolean(open & (1 << i)) }));
      const canReach1 = edges[0].some(edge => edge.to === 1);
      const sink = i => !states[i].external && edges[i].length === 1 &&
        edges[i][0].to === i && !edges[i][0].progress;
      const pair = !open && canReach1 && edges[1].some(edge => edge.to === 0) &&
        edges.every(row => row.every(edge => !edge.progress));
      assert.equal(findLivelock(states, 0) !== null, sink(0) || canReach1 && sink(1) || pair,
        `graph ${graph} external ${open}`);
    }
  }
});

// Exhaustive finite-domain cross-check; not a proof of unbounded progress.
function exhaustiveThreeState(find, assertEqual) {
  const n = 3;
  let checked = 0;
  // Independent oracle: enumerate nonempty subsets, then compute reachability
  // by Boolean transitive closure. Do not use the implementation's SCC search.
  for (let graph = 0; graph < 3 ** (n * n); graph++) {
    let digits = graph;
    const edges = Array.from({length:n}, () => []);
    const reach = Array.from({length:n}, (_,i) => Array.from({length:n}, (_,j) => i===j));
    for (let i=0;i<n;i++) for (let j=0;j<n;j++) {
      const digit = digits % 3; digits = Math.floor(digits/3);
      if (digit) {edges[i].push({to:j,progress:digit===2});reach[i][j]=true;}
    }
    for (let k=0;k<n;k++) for (let i=0;i<n;i++) for (let j=0;j<n;j++)
      reach[i][j] ||= reach[i][k] && reach[k][j];
    const traps = [];
    for (let mask=1;mask<(1<<n);mask++) {
      const members = Array.from({length:n},(_,i)=>i).filter(i=>mask&(1<<i));
      if (!members.some(i=>reach[0][i])) continue;
      if (!members.every(i=>edges[i].length && edges[i].every(e=>!e.progress && (mask&(1<<e.to))))) continue;
      if (!members.every(i=>members.every(j=>reach[i][j]))) continue;
      traps.push(mask);
    }
    // External completion OR a parked state invalidates a closed runnable trap.
    for (let disabled=0;disabled<(1<<n);disabled++) {
      const states=edges.map((row,i)=>({edges:row,runnable:true,external:Boolean(disabled&(1<<i))}));
      const expected=traps.some(mask=>!(mask&disabled));
      assertEqual(find(states,0)!==null,expected,`graph=${graph}, external=${disabled}`);
      checked++;
    }
  }
  return checked;
}

test('all three-state labelled graphs agree with a subset-closure oracle', () => {
  assert.equal(exhaustiveThreeState(findLivelock, assert.equal), 157464);
});

test('a possible infinite nonproductive path is not an inevitable closed trap', () => {
  assert.equal(findLivelock([state([step(0), step(1, true)]), state([])], 0), null);
  // A null result does not prove universal liveness: without fairness the self-loop may run forever.
});

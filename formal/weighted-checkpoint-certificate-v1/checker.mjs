// Standalone reference checker, NOT an integrated compiler or runtime gate.
// Each block commits positive bounded work, then optionally checkpoints at exit.
// Conservative: every block is considered an entry, including unreachable blocks.
export function certificate(blocks, budget) {
  if (!Array.isArray(blocks) || blocks.length === 0 || blocks.length > 4096 ||
      !Number.isSafeInteger(budget) || budget < 1) return null;
  const n = blocks.length, indegree = Array(n).fill(0), rank = Array(n).fill(0);
  let edges = 0;
  for (const b of blocks) {
    if (!b || !Number.isSafeInteger(b.cost) || b.cost < 1 || b.cost > budget ||
        typeof b.checkpoint !== 'boolean' || !Array.isArray(b.next)) return null;
    for (const w of b.next) {
      if (!Number.isSafeInteger(w) || w < 0 || w >= n || ++edges > 65536) return null;
      if (!b.checkpoint) ++indegree[w];
    }
  }
  const ready = [];
  for (let v = 0; v < n; v++) if (indegree[v] === 0) ready.push(v);
  for (let i = 0; i < ready.length; i++) {
    const v = ready[i], b = blocks[v];
    if (b.cost > budget - rank[v]) return null;
    const end = rank[v] + b.cost;
    if (!b.checkpoint) for (const w of b.next) {
      rank[w] = Math.max(rank[w], end);
      if (--indegree[w] === 0) ready.push(w);
    }
  }
  return ready.length === n ? rank : null;
}

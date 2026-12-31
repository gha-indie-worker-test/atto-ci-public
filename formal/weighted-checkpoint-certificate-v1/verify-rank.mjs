// Independently validate supplied ranks; trusted immutable CFG and sound costs/cuts required.
export function verify_rank(blocks, budget, rank) {
  if (!Array.isArray(blocks) || !Array.isArray(rank) || blocks.length !== rank.length ||
      blocks.length < 1 || blocks.length > 4096 || !Number.isSafeInteger(budget) || budget < 1) return false;
  let edges = 0;
  for (let v = 0; v < blocks.length; ++v) {
    const b = blocks[v], rv = rank[v];
    if (!b || !Number.isSafeInteger(rv) || rv < 0 || rv > budget ||
        !Number.isSafeInteger(b.cost) || b.cost < 1 || b.cost > budget-rv ||
        typeof b.checkpoint !== 'boolean' || !Array.isArray(b.next)) return false;
    const end = rv+b.cost;
    for (const w of b.next) {
      if (!Number.isSafeInteger(w) || w < 0 || w >= blocks.length || ++edges > 65536) return false;
      if (!b.checkpoint && (!Number.isSafeInteger(rank[w]) || rank[w] < end)) return false;
    }
  }
  return true;
}

// Exhaustive reduced-width host reference; no actual Atto compiler execution.
const MIN = -8, MAX = 7;
const ops = [
  [0, "delta"], [1, "delta"], [0, 1], [1, 0], [0, 0], [1, 1],
];
function staged(a, b, d, program, cut) {
  const scratch = [a, b];
  for (let pc = 0; pc < program.length; pc++) {
    if (pc === cut) return ["cancel", a, b];
    const [dst, src] = program[pc];
    const value = scratch[dst] + (src === "delta" ? d : scratch[src]);
    if (value < MIN || value > MAX) return ["overflow", a, b];
    scratch[dst] = value;
  }
  if (cut === program.length) return ["cancel", a, b];
  return ["commit", ...scratch];
}
function oracle(a, b, d, program, cut) {
  const history = [];
  const get = slot => {
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i][0] === slot) return history[i][1];
    }
    return slot === 0 ? a : b;
  };
  for (let i = 0; i <= program.length; i++) {
    if (i === cut) return ["cancel", a, b];
    if (i === program.length) return ["commit", get(0), get(1)];
    const [dst, src] = program[i];
    const total = BigInt(get(dst)) + BigInt(src === "delta" ? d : get(src));
    if (BigInt.asIntN(4, total) !== total) return ["overflow", a, b];
    history.push([dst, Number(total)]);
  }
  throw Error("unreachable");
}
function defective(a, b, d, program, cut, mode) {
  const scratch = [a, b], original = [a, b];
  for (let i = 0; i < program.length; i++) {
    if (i === cut) return ["cancel", ...(mode === "prefix" ? scratch : original)];
    const [dst, src] = program[i];
    const v = scratch[dst] + (src === "delta" ? d : (mode === "stale" ? original[src] : scratch[src]));
    if (v < MIN || v > MAX) return ["overflow", ...(mode === "prefix" ? scratch : original)];
    scratch[dst] = v;
  }
  if (cut === program.length) return ["cancel", ...(mode === "prefix" ? scratch : original)];
  return ["commit", ...scratch];
}
const equal = (a, b) => a.every((v, i) => v === b[i]);
function verify() {
  const counts = { commit: 0, overflow: 0, cancel: 0 };
  const mutants = { prefix: 0, stale: 0 };
  let cases = 0;
  for (let a = MIN; a <= MAX; a++) for (let b = MIN; b <= MAX; b++)
    for (let d = MIN; d <= MAX; d++) for (const x of ops) for (const y of ops)
      for (const cut of [0, 1, 2, 3]) {
        const program = [x, y], want = oracle(a, b, d, program, cut);
        const got = staged(a, b, d, program, cut);
        if (!equal(got, want)) throw Error("reference mismatch");
        counts[got[0]]++; cases++;
        for (const m of Object.keys(mutants))
          if (!equal(defective(a, b, d, program, cut, m), want)) mutants[m]++;
      }
  if (Object.values(mutants).some(n => n === 0)) throw Error("missing mutant");
  return { cases, counts, mutants };
}
console.log(JSON.stringify(verify()));

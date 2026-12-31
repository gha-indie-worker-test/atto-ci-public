// Finite source-free reference model of homogeneous scalar result joins.
// No subtyping, numeric conversion, effects, exhaustiveness, or compiler proof.
// All-diverging arms are outside this restricted model and reported separately.
function verifyResultClauseJoinModel() {
  const types = ["int", "bool", "string"];
  const modes = ["match", "switch", "select", "await-select", "try-select"];
  const arms = [];
  for (const body of [...types, "diverge", "fallthrough"])
    for (const annotation of [null, ...types])
      for (const duplicate of [false, true])
        arms.push({body, annotation, duplicate});
  const mutations = ["skip-last", "ignore-annotation", "ignore-duplicate",
    "allow-fallthrough", "first-type-wins", "unwrap-future", "wrap-await",
    "unwrap-option", "redirect-return"];
  const counts = Object.fromEntries(mutations.map(m => [m, 0]));
  const carrier = (mode, type) => mode === "select" ? "Future<" + type + ">"
    : mode === "try-select" ? "Option<" + type + ">" : type;
  function oracle(xs, mode, outer) {
    if (xs.every(a => a.body === "diverge")) return "OUT_OF_SCOPE";
    if (xs.some(a => a.duplicate || a.body === "fallthrough"
      || (a.annotation !== null && a.body !== "diverge" && a.annotation !== a.body)
      || (outer !== null && a.annotation !== null && a.annotation !== outer))) return null;
    const constraints = new Set(xs.flatMap(a => [
      ...(a.body === "diverge" ? [] : [a.body]),
      ...(a.annotation === null ? [] : [a.annotation]),
      ...(outer === null ? [] : [outer])
    ]));
    if (constraints.size !== 1) return null;
    const type = [...constraints][0];
    return [type, carrier(mode, type), "ARM_RESULT"];
  }
  function fold(xs, mode, outer, mutation = "") {
    if (xs.every(a => a.body === "diverge")) return "OUT_OF_SCOPE";
    let joined = outer;
    let seen = false;
    function merge(type) {
      if (type === null) return true;
      if (joined === null) joined = type;
      return joined === type || mutation === "first-type-wins";
    }
    const work = mutation === "skip-last" && xs.length > 1 ? xs.slice(0, -1) : xs;
    for (const a of work) {
      if (a.duplicate && mutation !== "ignore-duplicate") return null;
      if (mutation !== "ignore-annotation" && !merge(a.annotation)) return null;
      if (a.body === "diverge") continue;
      if (a.body === "fallthrough") {
        if (mutation !== "allow-fallthrough") return null;
        seen = true;
        continue;
      }
      seen = true;
      if (!merge(a.body)) return null;
    }
    if (!seen || joined === null) return null;
    let result = joined;
    if (mode === "select" && mutation !== "unwrap-future") result = "Future<" + joined + ">";
    if (mode === "await-select" && mutation === "wrap-await") result = "Future<" + joined + ">";
    if (mode === "try-select" && mutation !== "unwrap-option") result = "Option<" + joined + ">";
    return [joined, result, mutation === "redirect-return" ? "CALLABLE_RETURN" : "ARM_RESULT"];
  }
  let checked = 0, admitted = 0, rejected = 0, outside = 0, reversalChecks = 0;
  function visit(xs) {
    for (const mode of modes) for (const outer of [null, ...types]) {
      const want = oracle(xs, mode, outer);
      if (want === "OUT_OF_SCOPE") { outside++; continue; }
      const expected = JSON.stringify(want);
      if (JSON.stringify(fold(xs, mode, outer)) !== expected)
        throw Error("join disagreement " + JSON.stringify({xs, mode, outer}));
      if (JSON.stringify(fold([...xs].reverse(), mode, outer)) !== expected)
        throw Error("type join changed under reversal");
      reversalChecks++;
      checked++;
      if (want === null) rejected++; else admitted++;
      for (const m of mutations)
        if (JSON.stringify(fold(xs, mode, outer, m)) !== expected) counts[m]++;
    }
    if (xs.length < 3) for (const a of arms) visit([...xs, a]);
  }
  for (const a of arms) visit([a]);
  if (Object.values(counts).some(n => n === 0)) throw Error("surviving mutation");
  return {checked, admitted, rejected, outside, reversalChecks, mutationCounts:counts};
}
console.log(JSON.stringify(verifyResultClauseJoinModel()));

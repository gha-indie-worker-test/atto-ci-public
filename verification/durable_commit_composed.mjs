// Bounded reference only; no production storage, scheduling, or quorum proof.
// Two operation IDs, two epochs, atomic durable transitions, trusted takeover.
function explore(mutant = "none") {
  // Two operation IDs, two ownership epochs. committed/ack are observer ghost
  // histories; log, snapshot, dedupe and outbox are the modeled durable store.
  const initial = [0, 0, 0, 0, 0, 0, 0, 0];
  const queue = [{ s: initial, trace: [] }];
  const seen = new Set([initial.join(",")]);
  let edges = 0;
  const coverage = new Set();
  let bad = null;
  function add(s, trace, action, violation = null) {
    edges++;
    const t = [...trace, action];
    const [, , committed, log, snap, dedupe, outbox, ack] = s;
    const error = violation ||
      ((log | snap) !== committed ? "lost committed state" : null) ||
      (dedupe !== committed ? "lost durable identity" : null) ||
      (outbox !== committed ? "non-atomic outbox" : null) ||
      ((ack & ~committed) ? "ack before durability" : null);
    if (error) { bad = { error, trace: t }; return; }
    const key = s.join(",");
    if (!seen.has(key)) { seen.add(key); queue.push({ s, trace: t }); }
  }
  for (let i = 0; i < queue.length && !bad; i++) {
    const { s, trace } = queue[i];
    const [epoch, pending, committed, log, snap, dedupe, outbox, ack] = s;
    if (epoch === 0) add([1, pending, committed, log, snap, dedupe, outbox, ack], trace, "takeover");
    if (pending) {
      coverage.add("crash");
      add([epoch, 0, committed, log, snap, dedupe, outbox, ack], trace, "crash/restart");
    }
    for (let op = 0; op < 2 && !bad; op++) {
      const bit = 1 << op;
      const attempt = 1 << (2 * epoch + op);
      if (!(pending & attempt)) add([epoch, pending | attempt, committed, log, snap, dedupe, outbox, ack], trace, `begin ${epoch}/${op}`);
      for (let owner = 0; owner < 2 && !bad; owner++) {
        const ticket = 1 << (2 * owner + op);
        if (!(pending & ticket)) continue;
        const rest = pending & ~ticket;
        if (owner !== epoch && mutant !== "stale") {
          coverage.add("stale_rejected");
          add([epoch, rest, committed, log, snap, dedupe, outbox, ack], trace, `reject stale ${owner}/${op}`);
        } else if (dedupe & bit) {
          coverage.add("retry");
          add([epoch, rest, committed, log, snap, dedupe, outbox, ack], trace, `retry ${owner}/${op}`);
        } else {
          coverage.add("commit");
          add([epoch, rest, committed | bit, log | bit, snap, dedupe | bit, mutant === "split" ? outbox : outbox | bit, ack], trace, `commit ${owner}/${op}`,
            owner !== epoch ? "stale owner committed" : committed & bit ? "duplicate commit" : null);
        }
      }
      if (!bad && !(ack & bit) && ((committed & bit) || (mutant === "early_ack" && (pending & attempt)))) {
        coverage.add("ack");
        add([epoch, pending, committed, log, snap, dedupe, outbox, ack | bit], trace, `ack ${op}`);
      }
    }
    if (bad) break;
    if ((snap | log) !== snap) {
      coverage.add("checkpoint");
      add([epoch, pending, committed, log, snap | log, dedupe, outbox, ack], trace, "publish checkpoint");
    }
    if (!bad && log && ((log & ~snap) === 0 || mutant === "early_prune")) {
      coverage.add("prune");
      add([epoch, pending, committed, 0, snap, mutant === "forget" ? dedupe & ~log : dedupe, outbox, ack], trace, "compact journal");
    }
    if (committed === 3 && ack === 3 && epoch === 1) coverage.add("both_acked_after_takeover");
  }
  return { states: seen.size, edges, coverage: [...coverage].sort(), bad };
}
function verify() {
  const baseline = explore();
  if (baseline.bad) throw Error(JSON.stringify(baseline));
  for (const key of ["ack","both_acked_after_takeover","checkpoint","commit","crash","prune","retry","stale_rejected"]) {
    if (!baseline.coverage.includes(key)) throw Error("Missing coverage: " + key);
  }
  const mutants = {};
  for (const [name, error] of Object.entries({stale:"stale owner committed",split:"non-atomic outbox",early_ack:"ack before durability",early_prune:"lost committed state",forget:"lost durable identity"})) {
    const result = explore(name);
    if (result.bad?.error !== error) throw Error("Undetected mutant " + name + ": " + JSON.stringify(result));
    mutants[name] = result.bad;
  }
  return {baseline, mutants};
}
console.log(JSON.stringify(verify(), null, 2));

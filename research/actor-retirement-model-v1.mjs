// Actor incarnation retirement: bounded host model v1.
// Companion to proposals/actor-incarnation-retirement-v1.md (R1-R8).
//
// HOST_MODEL_ONLY. One supervisor, two child slots, at most one restart in
// total, one ledger entry per incarnation, one pin (slot 0 only), one message
// per slot, one invocation per incarnation, heap budget 2 or 3 incarnation
// units. Owner decisions of 2026-12-25 are applied: the supervisor is notified
// after physical retirement or at the cleanup deadline (chapter 13), and mail
// is held for the actor instance until restart or end (chapter 18). Transitions are atomic and sequential: no weak memory, no
// real allocator, no scrub bytes, no timing, no guest or compiler execution.
//
// Usage:
//   node research/actor-retirement-model-v1.mjs                # explore and check
//   node research/actor-retirement-model-v1.mjs --write-vector # regenerate vector
//   node research/actor-retirement-model-v1.mjs --check-vector # fail if stale
//
// The vector (conformance/actor-incarnation-retirement-v1.json) is the
// backend-neutral replay set: each atto-source.* runtime maps the abstract
// action labels onto its own fixture and must reproduce the expected outcome.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const READY = "READY", QUIESCING = "QUIESCING", TEARING_DOWN = "TEARING_DOWN", RETIRING = "RETIRING";
const BUDGETS = [2, 3];
const MUTANTS = {
  reaper_reads_heap: "R4: after a panic the reaper releases resources by walking the (corrupt) heap",
  double_release: "R4: the ledger sweep releases an entry that drop glue already released",
  guest_after_panic: "R2: guest on_drop runs on the panic path",
  refund_before_quiescence: "R5: physical release ignores pins and active invocations",
  timeout_frees_pinned: "R7: a deadline frees pinned memory instead of quarantining it",
  notice_before_cleanup: "R6: a complete notice is published before physical retirement",
  mail_dropped_at_retirement: "Q4: retirement drops queued mail instead of holding it for the restart decision",
  restart_ignores_retiring_charge: "R6: restart admission ignores bytes still charged to a retiring incarnation",
  subtree_needs_supervisor: "R1/R8: reaper steps require the supervisor to be alive",
};

const newRec = (gen) => ({
  gen, st: READY, cause: "none", fenced: 0, revoked: 0, detached: 0, notified: "no",
  entry: 0, busy: 0, pin: 0, quar: 0, phys: 0, corrupt: 0, refund: 0,
  // violation flags, set only by mutant transitions
  dbl: 0, misdirected: 0, guestAfterPanic: 0, freedPinned: 0,
});
const START = { sup: 1, restarts: 0, slots: [[newRec(0)], [newRec(0)]], mail: ["none", "none"], ended: [0, 0] };
const setAt = (a, k, v) => a.map((x, i) => (i === k ? v : x));
const recs = (s) => s.slots.flat();
const charge = (s) => recs(s).filter((r) => !r.phys).length;
const nonRetiringCharge = (s) => recs(s).filter((r) => !r.phys && r.st !== RETIRING).length;

function steps(s, m, budget) {
  const out = [];
  const put = (label, k, i, patch, top = {}) => {
    const slots = s.slots.map((slot, kk) => slot.map((r, ii) => (kk === k && ii === i ? { ...r, ...patch } : r)));
    out.push([label, { ...s, ...top, slots }]);
  };
  const reaperMayRun = m !== "subtree_needs_supervisor" || s.sup === 1;

  s.slots.forEach((slot, k) => slot.forEach((r, i) => {
    const id = `${k}.${r.gen}`;
    if (r.phys) {
      if (r.notified === "no" && reaperMayRun) put(`runtime publishes complete notice ${id}`, k, i, { notified: "complete" });
      return;
    }
    // --- external completions (always eventually enabled) ---
    if (r.pin === 1) put(`external pin release ${id}`, k, i, { pin: 2 });
    // --- guest activity on a live incarnation ---
    if (r.st === READY && !r.revoked) {
      if (r.entry === 0) put(`acquire resource ${id}`, k, i, { entry: 1 });
      if (!r.busy) put(`start turn ${id}`, k, i, { busy: 1 });
      if (k === 0 && r.pin === 0) put(`take pin ${id}`, k, i, { pin: 1 });
    }
    if ((r.st === READY || r.st === QUIESCING) && r.busy) put(`end turn ${id}`, k, i, { busy: 0 });
    // --- termination causes ---
    if (r.st === READY) {
      put(s.sup ? `supervisor stops ${id}` : `runtime cascade stops ${id}`, k, i, { st: QUIESCING, cause: "clean" });
    }
    if (r.st === READY || r.st === QUIESCING || r.st === TEARING_DOWN) {
      put(`panic ${id}`, k, i, { st: RETIRING, cause: "panic", corrupt: 1, busy: 0 });
    }
    if (r.st === QUIESCING && !r.busy) put(`begin tear_down ${id}`, k, i, { st: TEARING_DOWN });
    if (r.st === TEARING_DOWN) {
      if (r.entry === 1) put(`drop glue releases resource ${id}`, k, i, { entry: 2 });
      put(`finish tear_down ${id}`, k, i, { st: RETIRING });
    }
    if (m === "guest_after_panic" && r.st === RETIRING && r.cause === "panic" && r.entry === 1) {
      put(`guest on_drop after panic ${id}`, k, i, { entry: 2, guestAfterPanic: 1 });
    }
    // --- reaper (trusted runtime, R1-R7) ---
    if (r.st !== RETIRING || !reaperMayRun) return;
    if (!r.fenced) put(`reaper fences ${id}`, k, i, { fenced: 1 });
    if (r.fenced && !r.revoked) put(`reaper revokes ${id}`, k, i, { revoked: 1 });
    if (r.revoked && !r.detached) {
      const mail = s.mail[k] !== "queued" ? s.mail[k] : m === "mail_dropped_at_retirement" ? "lost" : "held";
      put(`reaper detaches mailbox${mail === "lost" ? " and drops queued mail" : ""} ${id}`, k, i, { detached: 1 }, { mail: setAt(s.mail, k, mail) });
    }
    if (m === "notice_before_cleanup" && r.notified === "no") put(`runtime publishes complete notice ${id}`, k, i, { notified: "complete" });
    if (!r.detached) return;
    if (r.entry === 1) {
      if (m === "reaper_reads_heap") put(`reaper releases resource via heap walk ${id}`, k, i, { entry: 2, misdirected: r.corrupt ? 1 : r.misdirected });
      else put(`reaper releases ledger entry ${id}`, k, i, { entry: 2 });
    }
    if (m === "double_release" && r.entry === 2 && !r.dbl) put(`reaper re-releases ledger entry ${id}`, k, i, { dbl: 1 });
    if (r.pin === 1 && !r.quar) {
      if (m === "timeout_frees_pinned") put(`deadline frees pinned memory ${id}`, k, i, { phys: 1, refund: r.refund + 1, freedPinned: 1 }, {});
      else put(`deadline quarantines and publishes cleanup_incomplete ${id}`, k, i, { quar: 1, notified: "incomplete" });
    }
    const quiescent = !r.busy && r.pin !== 1;
    if (r.entry !== 1 && (quiescent || m === "refund_before_quiescence")) {
      put(`reaper physically retires ${id}`, k, i, { phys: 1, refund: r.refund + 1, freedPinned: r.pin === 1 || r.busy ? 1 : 0 });
    }
  }));

  // --- mail is addressed to the instance (slot), not to an incarnation (chapter 18) ---
  s.slots.forEach((slot, k) => {
    const last = slot[slot.length - 1];
    if (s.mail[k] === "none" && !s.ended[k]) {
      out.push([`send to instance ${k}`, { ...s, mail: setAt(s.mail, k, last.detached ? "held" : "queued") }]);
    }
    if (last.notified !== "no" && !s.ended[k]) {
      const mail = s.mail[k] === "held" ? "abandoned" : s.mail[k];
      out.push([`${s.sup ? "supervisor" : "runtime"} ends instance ${k}`, { ...s, mail: setAt(s.mail, k, mail), ended: setAt(s.ended, k, 1) }]);
    }
  });

  // --- supervisor policy (R1: never on the reclamation path) ---
  if (s.sup) {
    out.push(["supervisor dies", { ...s, sup: 0 }]);
    s.slots.forEach((slot, k) => {
      const last = slot[slot.length - 1];
      if (s.restarts >= 1 || slot.length !== 1 || s.ended[k] || last.notified === "no" || last.cause !== "panic") return;
      const used = m === "restart_ignores_retiring_charge" ? nonRetiringCharge(s) : charge(s);
      if (used + 1 > budget) return;
      const slots = s.slots.map((sl, kk) => (kk === k ? [...sl, newRec(last.gen + 1)] : sl));
      const mail = s.mail[k] === "held" ? "queued" : s.mail[k];
      out.push([`supervisor restarts slot ${k}`, { ...s, restarts: s.restarts + 1, slots, mail: setAt(s.mail, k, mail) }]);
    });
  }
  return out;
}

function violation(s, budget) {
  if (charge(s) > budget) return "budget overcommitted";
  if (s.mail.includes("lost")) return "queued mail silently lost";
  for (const slot of s.slots) {
    if (slot.length === 2 && !(slot[0].fenced && slot[0].notified !== "no")) return "successor admitted before predecessor was unobservable";
    for (const r of slot) {
      if (r.dbl) return "resource released twice";
      if (r.refund > 1) return "budget refunded twice";
      if (r.misdirected) return "reaper read a corrupt heap";
      if (r.guestAfterPanic) return "guest code ran after panic";
      if (r.freedPinned) return "memory freed while pinned or active";
      if (r.notified === "complete" && !r.phys) return "complete notice before physical retirement";
      if (r.notified === "incomplete" && !r.quar) return "cleanup_incomplete notice without quarantine";
      if (r.phys && r.entry === 1) return "memory freed with a live ledger entry";
      if (r.phys && r.refund !== 1) return "physical retirement without exactly one refund";
    }
  }
  return null;
}
const terminalViolation = (s) => {
  if (!recs(s).every((r) => r.phys)) return "incarnation never physically retired (leak)";
  if (!recs(s).every((r) => r.notified !== "no")) return "failure never reported";
  if (s.mail.some((x) => x === "held" || x === "queued")) return "mail never delivered or reported abandoned";
  return null;
};

function explore(m, budget) {
  const key = (s) => JSON.stringify(s);
  const states = [START], parent = [-1], via = [null], seen = new Map([[key(START), 0]]);
  const w = { transitions: 0, terminals: 0, cleanRetired: 0, panicRetired: 0, quarantinedThenRetired: 0, restartBeforePredecessorFreed: 0, restartRefusedForRetiringCharge: 0, restarts: 0, mailCarriedOver: 0, mailAbandoned: 0, orphanSubtreeRetired: 0 };
  const path = (j) => { const p = []; for (; j > 0; j = parent[j]) p.push(via[j]); return p.reverse(); };
  for (let j = 0; j < states.length; j++) {
    const s = states[j];
    const bad = violation(s, budget);
    if (bad) return { bad, path: path(j) };
    const choices = steps(s, m, budget);
    if (s.sup && s.restarts < 1 && charge(s) + 1 > budget && nonRetiringCharge(s) + 1 <= budget &&
        s.slots.some((sl) => sl.length === 1 && sl[0].notified !== "no" && sl[0].cause === "panic" && !sl[0].phys)) w.restartRefusedForRetiringCharge++;
    if (!choices.length) {
      const leak = terminalViolation(s);
      if (leak) return { bad: leak, path: path(j) };
      w.terminals++;
      if (!s.sup) w.orphanSubtreeRetired++;
    }
    for (const [label, next] of choices) {
      w.transitions++;
      if (label.startsWith("reaper physically retires")) {
        const r = recs(next).find((x, n) => x.phys && !recs(s)[n].phys);
        if (r.cause === "clean") w.cleanRetired++; else w.panicRetired++;
        if (r.quar) w.quarantinedThenRetired++;
      }
      if (label.startsWith("supervisor restarts")) {
        w.restarts++;
        const k = Number(label.at(-1));
        if (!s.slots[k][0].phys) w.restartBeforePredecessorFreed++;
        if (s.mail[k] === "held") w.mailCarriedOver++;
      }
      if (label.includes(" ends instance ") && s.mail[Number(label.at(-1))] === "held") w.mailAbandoned++;
      const k = key(next);
      if (!seen.has(k)) { seen.set(k, states.length); states.push(next); parent.push(j); via.push(label); }
    }
  }
  return { states: states.length, ...w };
}

// Shortest baseline trace to a state satisfying pred (BFS order).
function shortest(budget, pred, avoid = () => false, start = START) {
  const key = (s) => JSON.stringify(s);
  const q = [[start, []]], seen = new Set([key(start)]);
  for (let j = 0; j < q.length; j++) {
    const [s, p] = q[j];
    if (pred(s)) return p;
    for (const [label, next] of steps(s, "none", budget)) {
      if (avoid(label)) continue;
      const k = key(next);
      if (!seen.has(k)) { seen.add(k); q.push([next, [...p, label]]); }
    }
  }
  throw Error("no baseline witness");
}

// Replay a trace in the baseline: returns the reached state, or the index of the first refused action.
function replay(budget, actions) {
  let s = START;
  for (let n = 0; n < actions.length; n++) {
    const hit = steps(s, "none", budget).find(([label]) => label === actions[n]);
    if (!hit) return { refusedAt: n, state: s };
    s = hit[1];
  }
  return { state: s };
}
// Can the baseline retire everything from s without any supervisor action?
function completesWithoutSupervisor(s, budget) {
  const q = [s], seen = new Set([JSON.stringify(s)]);
  for (let j = 0; j < q.length; j++) {
    const t = q[j];
    if (recs(t).every((r) => r.phys)) return true;
    for (const [label, next] of steps(t, "none", budget)) {
      if (label.startsWith("supervisor") || label.startsWith("panic") || label.includes("stops")) continue;
      const k = JSON.stringify(next);
      if (!seen.has(k)) { seen.add(k); q.push(next); }
    }
  }
  return false;
}

function buildVector(mutantResults) {
  const all = (s) => recs(s).every((r) => r.phys);
  // Mail is queued before the crash, so these traces exercise holding it through retirement.
  const crash = ["send to instance 0", "panic 0.0"];
  const afterCrash = (pred) => [...crash, ...shortest(3, pred, undefined, replay(3, crash).state)];
  const vectors = [
    { id: "clean-stop-retires", kind: "accept", budget: 3, actions: shortest(3, (s) => s.slots[0][0].phys && s.slots[0][0].cause === "clean" && s.slots[0][0].entry === 2), expect: "slot 0 physically retired after clean stop; resource released once by drop glue; one refund" },
    { id: "panic-retires-from-ledger", kind: "accept", budget: 3, actions: shortest(3, (s) => s.slots[0][0].phys && s.slots[0][0].cause === "panic" && s.slots[0][0].entry === 2), expect: "slot 0 physically retired after panic; resource released by the ledger sweep without reading the heap; one refund" },
    { id: "pinned-deadline-quarantines-then-retires", kind: "accept", budget: 3, actions: shortest(3, (s) => s.slots[0][0].phys && s.slots[0][0].quar), expect: "quarantined while pinned; physically retired only after the external pin release" },
    { id: "restart-beside-quarantined-predecessor", kind: "accept", budget: 3, actions: shortest(3, (s) => s.slots[0].length === 2 && !s.slots[0][0].phys), expect: "successor admitted into a fresh heap after a cleanup_incomplete notice, while the quarantined predecessor stays charged" },
    { id: "restart-waits-for-physical-under-tight-budget", kind: "accept", budget: 2, actions: shortest(2, (s) => s.slots[0].length === 2 && !s.slots[1][0].phys), expect: "with budget 2 and a live sibling, the successor is admitted only after the predecessor's refund" },
    { id: "queued-mail-carries-over", kind: "accept", budget: 3, actions: afterCrash((s) => s.slots[0].length === 2 && s.mail[0] === "queued"), expect: "mail queued before the crash is held through retirement and delivered to the successor" },
    { id: "queued-mail-abandoned-at-end", kind: "accept", budget: 3, actions: afterCrash((s) => s.mail[0] === "abandoned"), expect: "when the instance ends instead of restarting, held mail is reported abandoned, never silently dropped" },
  ];
  // The supervisor dies first, while both children hold a resource; the runtime cascade then stops and retires them.
  const orphanPrefix = shortest(3, (s) => !s.sup && recs(s).every((r) => r.st === READY && r.entry === 1));
  const orphanTail = shortest(3, all, (label) => label.startsWith("panic"), replay(3, orphanPrefix).state);
  vectors.push({ id: "dead-supervisor-subtree-retires", kind: "accept", budget: 3, actions: [...orphanPrefix, ...orphanTail], expect: "the supervisor dies first; the runtime cascade stops both children and they are physically retired with no supervisor code" });
  for (const [m, r] of Object.entries(mutantResults)) {
    const budget = r.budget, actions = r.path;
    const rep = replay(budget, actions);
    let entry;
    if (rep.refusedAt === actions.length - 1) {
      entry = { kind: "refuse_last", expect: `a conforming runtime refuses the final action; otherwise: ${r.bad}` };
    } else if (rep.refusedAt === undefined && completesWithoutSupervisor(rep.state, budget)) {
      entry = { kind: "must_complete", expect: `after these actions every incarnation still reaches physical retirement with no supervisor action; otherwise: ${r.bad}` };
    } else {
      throw Error(`counterexample for ${m} does not classify against the baseline: ${JSON.stringify(rep)}`);
    }
    vectors.push({ id: `negative-${m.replaceAll("_", "-")}`, ...entry, budget, rule: MUTANTS[m], actions });
  }
  return {
    schema: "atto.actor-incarnation-retirement-v1",
    status: "TARGET_NOT_EXECUTED",
    generator: "research/actor-retirement-model-v1.mjs",
    notes: "Abstract action traces, not guest source. Each backend maps labels (slot.gen identifiers) onto its own fixture. accept: the trace must be executable and reach the expected outcome. refuse_last: every prefix action must succeed and the final action must be refused. must_complete: the trace must be executable and retirement must then complete without supervisor actions. Generated by a bounded HOST_MODEL_ONLY exploration; no backend has executed these vectors.",
    vectors,
  };
}

// Explorations are independent, so run up to four at once.
async function exploreAll(jobs) {
  const results = new Array(jobs.length);
  let next = 0;
  const lane = async () => {
    while (next < jobs.length) {
      const n = next++;
      results[n] = await new Promise((resolve, reject) => {
        const w = new Worker(new URL(import.meta.url), { workerData: jobs[n] });
        w.once("message", resolve);
        w.once("error", reject);
        w.once("exit", (code) => reject(Error(`exploration ${jobs[n].m} exited with ${code} and no result`)));
      });
    }
  };
  await Promise.all(Array.from({ length: 4 }, lane));
  return results;
}

async function main() {
  const jobs = ["none", ...Object.keys(MUTANTS)].flatMap((m) => BUDGETS.map((budget) => ({ m, budget })));
  const results = await exploreAll(jobs);
  const result = (m, budget) => results[jobs.findIndex((j) => j.m === m && j.budget === budget)];
  const report = { baseline: {}, mutants: {} };
  for (const budget of BUDGETS) {
    const r = result("none", budget);
    if (r.bad) throw Error(`baseline violation at budget ${budget}: ${r.bad}\n${r.path.join("\n")}`);
    for (const w of ["terminals", "cleanRetired", "panicRetired", "quarantinedThenRetired", "restarts", "mailCarriedOver", "mailAbandoned", "orphanSubtreeRetired"]) {
      if (!r[w]) throw Error(`baseline budget ${budget}: missing positive witness ${w}`);
    }
    if (budget === 2 && !r.restartRefusedForRetiringCharge) throw Error("budget 2 never refused a restart for retiring charge");
    if (budget === 3 && !r.restartBeforePredecessorFreed) throw Error("budget 3 never restarted beside a quarantined predecessor");
    report.baseline[`budget${budget}`] = r;
  }
  const chosen = {};
  for (const m of Object.keys(MUTANTS)) {
    const found = BUDGETS.map((b) => ({ budget: b, ...result(m, b) })).filter((r) => r.bad);
    if (!found.length) throw Error(`undetected mutant ${m}`);
    const best = found.reduce((a, b) => (b.path.length < a.path.length ? b : a));
    chosen[m] = best;
    report.mutants[m] = { detectedAtBudgets: found.map((r) => r.budget), violation: best.bad, counterexampleLength: best.path.length };
  }
  console.log(JSON.stringify(report, null, 2));

  const here = dirname(fileURLToPath(import.meta.url));
  const vectorPath = join(here, "..", "conformance", "actor-incarnation-retirement-v1.json");
  const text = JSON.stringify(buildVector(chosen), null, 2) + "\n";
  if (process.argv.includes("--write-vector")) {
    writeFileSync(vectorPath, text);
    console.log(`wrote ${vectorPath}`);
  } else if (process.argv.includes("--check-vector")) {
    if (readFileSync(vectorPath, "utf8") !== text) throw Error("conformance vector is stale; rerun with --write-vector");
    console.log("conformance vector matches the model");
  }
  console.log("HOST_MODEL_ONLY: no guest, compiler or runtime certification");
}
if (isMainThread) await main();
else parentPort.postMessage(explore(workerData.m, workerData.budget));

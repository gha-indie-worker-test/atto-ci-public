// HOST_MODEL_ONLY. Bounded reference model for
// proposals/clocked-hardware-actors-v1.md. It checks the proposed cycle rules
// against the sequential actor semantics; it is not compiler or RTL evidence.
//
//   node verification/clocked-hardware-actor-v1.mjs           check everything
//   node verification/clocked-hardware-actor-v1.mjs --trace   print the example
//
// The actor is the proposal's Accumulator: state `total`, message `amount`,
// reply `total + amount`, checked unsigned addition.

const reset = () => ({mail: [], total: 0, reply: null, faulted: false});

// Outputs depend on registered state and `rst` only.
const outputs = (s, i, cfg, bug) => ({
  in_ready: !i.rst && (bug === 'accept-when-full' || s.mail.length < cfg.capacity),
  out_valid: !i.rst && s.reply !== null,
  out_error: s.reply?.error ?? false,
  out_reply: s.reply && !s.reply.error ? s.reply.value : 0,
  fault: !i.rst && s.faulted,
});

function step(s, i, cfg, bug) {
  const o = outputs(s, i, cfg, bug);
  const event = {o, accepted: null, turn: null, delivered: null};
  if (i.rst) return {next: reset(), event};
  const n = {...s, mail: [...s.mail]};
  if (o.out_valid && i.out_ready) {
    event.delivered = s.reply;
    n.reply = null;
  }
  const slotFree = n.reply === null || bug === 'ignore-reply-backpressure';
  if (s.mail.length > 0 && slotFree && (!s.faulted || bug === 'run-while-faulted')) {
    const amount = n.mail.shift();
    const sum = s.total + amount;
    const error = sum > cfg.max;
    event.turn = {amount};
    if (!error || bug === 'commit-failed-turn') n.total = error ? sum & cfg.max : sum;
    if (error) n.faulted = true;
    n.reply = error ? {error, value: 0} : {error, value: sum};
    if (error && bug === 'drop-error-reply') n.reply = null;
    if (error && bug === 'redeliver-failed-mail') n.mail.unshift(amount);
  }
  if (s.faulted && i.restart) {
    n.faulted = false;
    if (bug === 'flush-mail-on-restart') n.mail = [];
    if (bug === 'reset-state-on-restart') n.total = 0;
  }
  if (i.in_valid && o.in_ready) {
    event.accepted = i.in_amount;
    n.mail.push(i.in_amount);
  }
  return {next: n, event};
}

const fail = message => { throw new Error(message); };
const same = (a, b) => a.error === b.error && a.value === b.value;

// Explore every input sequence up to `depth`, comparing with the sequential
// actor: one message at a time, in order; a failed turn changes nothing.
function explore(cfg, depth, bug) {
  let traces = 0;
  const inputs = [];
  for (const amount of [null, 1, cfg.max])
    for (const out_ready of [false, true])
      for (const restart of [false, true])
        inputs.push({rst: false, in_valid: amount !== null, in_amount: amount ?? 0, out_ready, restart});
  const go = (s, spec, left) => {
    if (left === 0) { traces++; return; }
    for (const i of inputs) {
      const {next, event} = step(s, i, cfg, bug);
      let {pending, total, replies, faulted} = spec;
      // P5: no turn starts while faulted.
      if (event.turn && faulted) fail('P5 turn ran while faulted');
      if (faulted && i.restart) faulted = false;
      if (event.turn) {
        // P1: accepted mail starts once, in acceptance order.
        if (pending[0] !== event.turn.amount) fail('P1 order or duplication');
        pending = pending.slice(1);
        const sum = total + event.turn.amount, error = sum > cfg.max;
        if (error) faulted = true; else total = sum;
        replies = [...replies, {error, value: error ? 0 : sum}];
      }
      if (event.accepted !== null) pending = [...pending, event.accepted];
      // P2: replies arrive once each, in turn order, with the right value.
      if (event.delivered) {
        if (!replies.length || !same(replies[0], event.delivered)) fail('P2 wrong reply');
        replies = replies.slice(1);
      }
      if (replies.length !== (next.reply ? 1 : 0)) fail('P2 reply lost or overwritten');
      if (next.reply && !same(next.reply, replies[0])) fail('P2 staged reply');
      // P3: committed state equals the sequential actor's state.
      if (next.total !== total) fail('P3 state');
      // P4: bounded, and nothing accepted is lost.
      if (next.mail.length > cfg.capacity) fail('P4 capacity');
      if (next.mail.join() !== pending.join()) fail('P4 lost mail');
      if (next.faulted !== faulted) fail('P5 fault flag');
      // P6: a stalled reply stays valid and unchanged.
      if (event.o.out_valid && !i.out_ready) {
        const after = outputs(next, i, cfg, bug);
        if (!after.out_valid || after.out_reply !== event.o.out_reply ||
            after.out_error !== event.o.out_error) fail('P6 unstable reply');
      }
      go(next, {pending, total, replies, faulted}, left - 1);
    }
  };
  go(reset(), {pending: [], total: 0, replies: [], faulted: false}, depth);
  return traces;
}

// P7: reset from any reachable state empties everything and handshakes nothing.
function checkReset(cfg) {
  const seen = new Map([[JSON.stringify(reset()), reset()]]);
  for (const s of seen.values()) {
    const r = step(s, {rst: true, in_valid: true, in_amount: 1, out_ready: true, restart: true}, cfg);
    if (JSON.stringify(r.next) !== JSON.stringify(reset())) fail('P7 reset state');
    if (r.event.o.in_ready || r.event.o.out_valid || r.event.o.fault) fail('P7 output in reset');
    for (let amount = 0; amount <= cfg.max; amount++)
      for (const in_valid of [false, true]) for (const out_ready of [false, true]) for (const restart of [false, true]) {
        const {next} = step(s, {rst: false, in_valid, in_amount: amount, out_ready, restart}, cfg);
        const key = JSON.stringify(next);
        if (!seen.has(key)) seen.set(key, next);
      }
  }
  return seen.size;
}

function printTrace() {
  const cfg = {capacity: 2, max: 255};
  const send = a => ({in_valid: true, in_amount: a}), idle = {in_valid: false, in_amount: 0};
  const rows = [
    {...send(200), out_ready: true}, {...send(100), out_ready: true}, {...send(5), out_ready: true},
    {...idle, out_ready: true}, {...idle, out_ready: true, restart: true},
    {...idle, out_ready: true}, {...idle, out_ready: true},
  ];
  let s = reset();
  console.log('| Cycle | in_valid / amount | in_ready | queued | total | out_valid | reply | fault | restart |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  rows.forEach((row, cycle) => {
    const i = {rst: false, restart: false, ...row};
    const {next, event: {o}} = step(s, i, cfg);
    const reply = !o.out_valid ? '-' : o.out_error ? 'error' : o.out_reply;
    console.log(`| ${cycle} | ${i.in_valid ? i.in_amount : '-'} | ${+o.in_ready} | ${s.mail.length} | ${s.total} | ${+o.out_valid} | ${reply} | ${+o.fault} | ${+i.restart} |`);
    s = next;
  });
}

if (process.argv.includes('--trace')) printTrace();
else {
  const depth = 5;
  let traces = 0, states = 0;
  for (const capacity of [1, 2]) {
    const cfg = {capacity, max: 3};
    traces += explore(cfg, depth);
    states += checkReset(cfg);
  }
  const bugs = ['accept-when-full', 'ignore-reply-backpressure', 'run-while-faulted', 'commit-failed-turn',
    'drop-error-reply', 'redeliver-failed-mail', 'flush-mail-on-restart', 'reset-state-on-restart'];
  for (const bug of bugs) {
    let caught = null;
    for (const capacity of [1, 2]) {
      if (caught) break;
      try { explore({capacity, max: 3}, depth, bug); } catch (e) { caught = e.message; }
    }
    if (!caught) fail('mutant survived: ' + bug);
    console.log('mutant caught: ' + bug + ' (' + caught + ')');
  }
  console.log(`HOST_MODEL_ONLY PASS: ${traces} input traces of ${depth} cycles, ${states} reachable states reset, ${bugs.length} mutants caught`);
}

// TXR07/TXR08: bounded composition of durable transaction application,
// outbox publication, replay, atomic subscriber effect/dedup and acknowledgement.
// Certificate verification, trusted scoped receipts and atomic durable updates
// are assumptions. No consensus, database, transport or compiler implementation.
import assert from 'node:assert/strict';

function explore(n, defect = 'none') {
  const all = (1 << n) - 1;
  const bits = x => x.toString(2).replace(/0/g, '').length;
  // [prepare mask, decision (0 pending,1 commit,2 abort), applied mask,
  //  durable outbox, delivery in flight, durable dedup, effect count,
  //  durable ack, coordinator online, subscriber online]
  const initial = [0,0,0,0,0,0,0,0,1,1];
  const queue = [{s:initial,parent:-1,event:'initial'}];
  const seen = new Set([initial.join(',')]);
  const coverage = Object.create(null);
  let edges = 0;
  for (let i = 0; i < queue.length; i++) {
    const {s} = queue[i];
    const [prepared,decision,applied,outbox,flight,dedup,effects,ack,co,sub] = s;
    const violation = decision === 1 && prepared !== all ? 'incomplete preparation'
      : applied && (decision !== 1 || (applied & prepared) !== applied) ? 'unadmitted apply'
      : outbox && (decision !== 1 || applied !== all) ? 'premature publication'
      : effects > 1 ? 'duplicate subscriber effect'
      : dedup && effects !== 1 ? 'dedup without effect'
      : ack && (!dedup || effects !== 1 || !outbox) ? 'ack without settlement'
      : (flight || dedup || effects) && !outbox ? 'uncommitted delivery' : '';
    if (violation) {
      const trace = [];
      for (let j = i; j >= 0; j = queue[j].parent) trace.push(queue[j].event);
      return {n,defect,violation,trace:trace.reverse()};
    }
    const add = (event,updates) => {
      const next = s.slice();
      for (const [index,value] of updates) next[index] = value;
      edges++;
      coverage[event] = (coverage[event] || 0) + 1;
      const key = next.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        queue.push({s:next,parent:i,event});
      }
    };
    add(co ? 'coordinator crash' : 'coordinator recover', [[8,1-co]]);
    add(sub ? 'subscriber crash' : 'subscriber recover', [[9,1-sub],...(sub ? [[4,0]] : [])]);
    if (!decision) {
      for (let b = 1; b <= all; b <<= 1) if (!(prepared & b)) add('prepare',[[0,prepared|b]]);
      if (co && (prepared === all || defect === 'majority_prepare' && bits(prepared) > n/2)) add('commit',[[1,1]]);
      if (co) add('abort',[[1,2]]);
    }
    if (decision === 1) {
      for (let b = 1; b <= all; b <<= 1) if (!(applied & b) && (prepared & b)) add('apply',[[2,applied|b]]);
    }
    if (co && !outbox && (decision === 1 && (applied === all || defect === 'early_outbox') || decision === 2 && defect === 'abort_outbox')) {
      add('publish outbox',[[3,1]]);
    }
    if (co && outbox && !ack && !flight) add(dedup ? 'retry after settle' : 'dispatch',[[4,1]]);
    if (flight) {
      add('drop delivery or ack',[[4,0]]);
      if (sub) {
        if (!dedup) {
          if (defect === 'split_settlement') {
            add('effect without dedup',[[6,effects+1],[4,0]]);
            if (effects) add('dedup after effect',[[5,1]]);
          } else add('atomic settle',[[5,1],[6,effects+1]]);
        } else add('deduplicated replay',[]);
      }
      if (co && (dedup || defect === 'early_ack')) add('ack',[[7,1],[4,0]]);
    }
  }
  return {n,defect,states:queue.length,edges,coverage};
}

for (const n of [3,5]) {
  const good = explore(n);
  assert.equal(good.violation,undefined);
  for (const event of ['prepare','commit','abort','apply','publish outbox','dispatch','atomic settle','retry after settle','deduplicated replay','drop delivery or ack','ack','coordinator crash','subscriber crash']) {
    assert.ok(good.coverage[event], `missing reachable event: ${event}`);
  }
  console.log(JSON.stringify(good));
  for (const defect of ['majority_prepare','early_outbox','abort_outbox','split_settlement','early_ack']) {
    const bad = explore(n,defect);
    assert.ok(bad.violation, `surviving mutant: ${defect}`);
    console.log(JSON.stringify(bad));
  }
}

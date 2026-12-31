import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../fixtures/progressive-correctness/order.atto', import.meta.url), 'utf8');
const proposal = readFileSync(new URL('../proposals/progressive-correctness-state-machine-v1.md', import.meta.url), 'utf8');

// Deliberately restricted fixture reader. No general Atto parsing or guest claim.
function graph(text) {
  const lines = text.trim().split('\n').map(x => x.trim()).filter(Boolean);
  assert.equal(lines.shift(), 'define state_machine Order as');
  assert.equal(lines.pop(), 'end');
  const states = new Map(), edges = new Set(), roots = [];
  for (const line of lines) {
    const state = /^(?:(initial|terminal) )?state (\w+) \{ (.+) \}$/.exec(line);
    if (state) {
      const [, kind, name, body] = state;
      assert(!states.has(name), 'duplicate state');
      if (kind === 'initial') roots.push(name);
      const fields = new Map();
      assert(body.endsWith(';'));
      for (const field of body.slice(0,-1).split('; ')) {
        const [, type, key] = /^(\w+) (\w+)$/.exec(field) ?? [];
        assert(key && !fields.has(key), 'invalid field');
        fields.set(key,type);
      }
      states.set(name,{terminal:kind === 'terminal',fields});
    } else {
      const edge = /^transition (\w+ -> \w+);$/.exec(line);
      assert(edge && !edges.has(edge[1]), 'invalid edge');
      edges.add(edge[1]);
    }
  }
  assert.equal(roots.length,1,'one initial state');
  const outgoing = new Map([...states.keys()].map(k => [k,[]]));
  for (const edge of edges) {
    const [a,b] = edge.split(' -> ');
    assert(states.has(a) && states.has(b),'unknown endpoint');
    assert(!states.get(a).terminal,'terminal edge');
    outgoing.get(a).push(b);
  }
  const reached = new Set(roots);
  for (const k of reached) {
    const next = outgoing.get(k);
    assert(states.get(k).terminal || next.length,'dead end');
    next.forEach(x => reached.add(x));
  }
  assert.equal(reached.size,states.size,'unreachable state');
  return {states,edges,initial:roots[0]};
}

const order = graph(source);
const actions = new Map([['Pending -> Paid','pay'],['Pending -> Cancelled','cancel'],['Paid -> Shipped','ship']]);
test('the proposal and the fixture agree on representation and entry', () => {
  assert(proposal.includes(source));
  assert.equal(order.initial,'Pending');
  assert.deepEqual([...order.states].map(([k,v]) => [k,...v.fields]),[
    ['Pending',['cart','Cart']],['Paid',['cart','Cart'],['receipt','PaymentReceipt']],
    ['Shipped',['receipt','PaymentReceipt'],['tracking','TrackingNumber']],
    ['Cancelled',['reason','CancellationReason']]
  ]);
  assert.deepEqual(order.edges,new Set(actions.keys()));
});
test('malformed declarations fail at the expected rule', () => {
  for (const [from,to,reason] of [
    ['initial state','state',/one initial/],['state Paid','initial state Paid',/one initial/],
    ['state Paid','state Pending',/duplicate state/],['Cart cart;','Cart cart; Cart cart;',/invalid field/],
    ['-> Paid;', '-> Missing;',/unknown endpoint/],
    ['\nend','\ntransition Paid -> Shipped;\nend',/invalid edge/],
    ['\nend','\ntransition Shipped -> Cancelled;\nend',/terminal edge/],
    ['terminal state Shipped','state Shipped',/dead end/],
    ['transition Pending -> Cancelled;','',/unreachable state/]
  ]) assert.throws(() => graph(source.replace(from,to)),reason);
});

// Abstract grant, payload and proof inputs. Object identity models a live owner.
// No serialization, concurrency, cryptographic or distributed guarantees.
function instance(start) {
  let live = Object.freeze({state:start,revision:0});
  return {
    current: () => live,
    step(owner,to,grant,validPayload,evidence) {
      const edge = live.state+' -> '+to;
      if (owner !== live || !order.edges.has(edge) || grant.action !== actions.get(edge) ||
          grant.order !== 17 || !grant.live || !validPayload ||
          !['proved','checked'].includes(evidence)) return false;
      live = Object.freeze({state:to,revision:live.revision+1});
      return true;
    }
  };
}

test('all ordered state pairs, grant scopes, payload, ownership and evidence classes', () => {
  let accepted = 0, total = 0;
  for (const from of order.states.keys())
  for (const to of order.states.keys())
  for (const action of ['pay','cancel','ship','none'])
  for (const id of [17,18])
  for (const active of [true,false])
  for (const valid of [true,false])
  for (const current of [true,false])
  for (const evidence of ['proved','checked','unknown','timeout','stale']) {
    const machine = instance(from), before = machine.current();
    const grant = {action,order:id,live:active};
    const ok = machine.step(current ? before : {...before},to,grant,valid,evidence);
    const expected = actions.get(from+' -> '+to) === action && id===17 && active && valid &&
                     current && (evidence==='proved' || evidence==='checked');
    assert.equal(ok,expected);
    total++;
    if (ok) {
      accepted++;
      assert.deepEqual(machine.current(),{state:to,revision:1});
    } else assert.equal(machine.current(),before);
  }
  assert.deepEqual([accepted,total],[6,5120]);
});
test('retry after rejection, reject stale owner on a legal next edge, finish once', () => {
  const m=instance(order.initial), first=m.current();
  const pay={action:'pay',order:17,live:true}, ship={...pay,action:'ship'};
  assert(!m.step(first,'Paid',pay,false,'checked'));
  assert(m.step(first,'Paid',pay,true,'checked'));
  assert(!m.step(first,'Shipped',ship,true,'proved'));
  assert(m.step(m.current(),'Shipped',ship,true,'proved'));
  assert.deepEqual(m.current(),{state:'Shipped',revision:2});
  assert(!m.step(m.current(),'Cancelled',{...pay,action:'cancel'},true,'checked'));
});

test('consuming transitions mark both formal and actual with take!', () => {
  assert(proposal.includes('pay(take! Order<Pending> pending'));
  assert(proposal.includes('pay(take! pending, receipt)'));
  assert.doesNotMatch(proposal, /\brt\s+take\b/);
});

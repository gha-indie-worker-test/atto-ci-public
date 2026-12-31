// Finite reference semantics for one linear transaction and one Proxy request.
// Inputs are resolved closed-world graphs. No source-name authority inference.
const deny = (code, detail) => { throw Object.assign(new Error(code+' '+detail), {code}); };
const effects = new Set(['alloc','suspend','block','network','throw','raise','panic','cancel']);
// Input is plain resolved graph data. Reject extra fields instead of silently
// losing constraints such as a misspelled critical flag or effect ceiling.
function record(value, required, optional, code) {
  if (value===null || typeof value!=='object' || Object.getPrototypeOf(value)!==Object.prototype ||
      required.some(k=>!Object.hasOwn(value,k)) ||
      Reflect.ownKeys(value).some(k=>!(required.includes(k)||optional.includes(k)) ||
        !Object.hasOwn(Object.getOwnPropertyDescriptor(value,k),'value')))
    deny(code,'invalid record');
}
export function verifyEffects(functions) {
  if (!Array.isArray(functions)) deny('E_SIGNATURE','expected array');
  for (const f of functions) record(f,['id','direct','ceiling','calls'],[],'E_SIGNATURE');
  const summaries = new Map(), callers = new Map(), queue = [];
  for (const {id,direct,ceiling,calls} of functions) {
    if (typeof id !== 'string' || !id || summaries.has(id) ||
        ![direct,ceiling,calls].every(Array.isArray)) deny('E_SIGNATURE',id);
    for (const effect of [...direct,...ceiling])
      if (!effects.has(effect)) deny('E_UNKNOWN_EFFECT',effect);
    summaries.set(id,new Set(direct));
    callers.set(id,new Set());
    for (const effect of new Set(direct)) queue.push([id,effect]);
  }
  for (const {id,calls} of functions) for (const target of calls) {
    if (!callers.has(target)) deny('E_UNKNOWN_CALL',target);
    callers.get(target).add(id);
  }
  // Each (function, effect) propagates at most once, including recursive SCCs.
  for (let i=0;i<queue.length;i++) {
    const [id,effect]=queue[i];
    for (const caller of callers.get(id)) if (!summaries.get(caller).has(effect)) {
      summaries.get(caller).add(effect);
      queue.push([caller,effect]);
    }
  }
  for (const {id,ceiling} of functions) for (const effect of summaries.get(id))
    if (!ceiling.includes(effect)) deny('E_EFFECT_CEILING',id+' '+effect);
  return summaries;
}

const transitions = new Map([
  ['read',['owned','owned']], ['borrow',['owned','loan']],
  ['release',['loan','owned']], ['move',['owned','moved']],
  ['commit',['owned','committed']], ['rollback',['owned','rolled_back']],
  ['send',['owned','pending']], ['ack',['pending','committed']],
  ['reject',['pending','owned']], ['timeout',['pending','pending']],
  ['recover',['pending','pending']]
]);
const exits = new Set(['return','error','raise','cancel','panic']);
const terminal = new Set(['committed','rolled_back','moved']);
export function verifyDisposition(graph,functions) {
  const summaries=verifyEffects(functions);
  const work=[[0,'owned']], seen=new Set();
  if (!Array.isArray(graph) || !graph.length) deny('E_GRAPH','empty');
  // Validate every edge before deduplication. Otherwise "0" and 0 can
  // collapse to the same visited key and conceal a malformed successor.
  for (const node of graph) {
    record(node,['op','next'],['critical','callee'],'E_GRAPH');
    const {op,next,callee}=node;
    if (!Array.isArray(next) || (Object.hasOwn(node,'critical') && typeof node.critical!=='boolean') ||
        Object.hasOwn(node,'callee') !== (op==='call')) deny('E_GRAPH','invalid node');
    for (const target of next)
      if (!Number.isSafeInteger(target) || target<0 || target>=graph.length) deny('E_GRAPH','invalid target');
    if (op==='call') {
      const summary=summaries.get(callee);
      if (!summary) deny('E_UNKNOWN_CALL',callee);
      // Normal edge, then each possible nonlocal exit in this fixed order.
      const count=1+['throw','raise','cancel','panic'].filter(e=>summary.has(e)).length;
      if (next.length!==count) deny('E_MISSING_EDGE',callee);
    } else {
      const count=exits.has(op)?0:op==='branch'?2:transitions.has(op)?1:-1;
      if (next.length!==count) deny('E_GRAPH','unknown operation or edge count');
    }
  }
  for(let i=0;i<work.length;i++) {
    const [pc,state]=work[i], key=pc+'/'+state;
    if (seen.has(key)) continue;
    seen.add(key);
    const {op,next,callee,critical=false}=graph[pc];
    if (exits.has(op)) {
      if (!terminal.has(state)) deny('E_LINEAR_EXIT',op+' '+state);
      continue;
    }
    let after=state;
    if (op==='call') {
      const summary=summaries.get(callee);
      if ((critical || state==='loan') && (summary.has('suspend') || summary.has('block')))
        deny('E_PARKING',callee);
    } else if (op!=='branch') {
      const t=transitions.get(op);
      if (!t || t[0]!==state) deny('E_TYPESTATE',op+' '+state);
      if (critical && ['send','recover'].includes(op)) deny('E_PARKING',op);
      after=t[1];
    }
    for (const target of next) work.push([target,after]);
  }
  return seen.size;
}

// Atomic abstract settlement. A timeout leaves the obligation outstanding.
// Recovery advances the fence, retaining the stable operation identity.
// The caller must have independently verified the durable decision.
export function openSession(actor,incarnation,operation,epoch) {
  const valid=x=>typeof x==='bigint' && x>=0n && x<1n<<64n;
  if (![actor,incarnation,operation,epoch].every(valid)) deny('E_ID','invalid');
  let pending=true;
  return Object.freeze({
    recover(next) {
      if (!pending || !valid(next) || next<=epoch) return false;
      epoch=next;
      return true;
    },
    settle(message) {
      // Snapshot external fields before inspecting live state.
      const {actor:a,incarnation:i,operation:o,epoch:e,decision}=message;
      if (!pending || a!==actor || i!==incarnation || o!==operation || e!==epoch ||
          !['commit','abort'].includes(decision)) return false;
      pending=false;
      return true;
    }
  });
}

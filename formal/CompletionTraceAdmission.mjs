// Bounded candidate completion-history checker. No backend refinement or provenance claim.
export function checkCompletionTrace(input, maxStates=100000) {
  const invalid = reason => ({status:"invalid",reason});
  if (!Number.isSafeInteger(maxStates)||maxStates<1||maxStates>100000) return invalid("budget");
  const fields = (o,k) => o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===k;
  const states=["absent","queued","running","success","failure","cancelled"];
  const actions=["enqueue","start","succeed","fail","cancel"];
  const next=[[1,0,0,0,0],[1,2,1,1,5],[2,2,3,4,5],[3,3,3,3,3],[4,4,4,4,4],[5,5,5,5,5]];
  if (!fields(input,"final,initial,operations")||!Array.isArray(input.initial)||!Array.isArray(input.final)||!Array.isArray(input.operations)) return invalid("shape");
  const count=input.initial.length,n=input.operations.length;
  if(count<1||count>8||input.final.length!==count||n>16) return invalid("size");
  if (![...input.initial,...input.final].every(s=>states.includes(s))) return invalid("state");
  const initial=input.initial.map(s=>states.indexOf(s)),final=input.final.map(s=>states.indexOf(s));
  const endpoints=new Set(),ids=new Set(),ops=[];
  for(const op of input.operations) {
    if(!fields(op,"action,changed,id,invoke,respond,slot")||typeof op.id!=="string"||!op.id.length||op.id.length>128||ids.has(op.id)||!Number.isSafeInteger(op.slot)||op.slot<0||op.slot>=count||!actions.includes(op.action)||typeof op.changed!=="boolean"||!Number.isSafeInteger(op.invoke)||!Number.isSafeInteger(op.respond)||op.invoke<0||op.respond<=op.invoke||endpoints.has(op.invoke)||endpoints.has(op.respond))return invalid("operation");
    endpoints.add(op.invoke);endpoints.add(op.respond);ids.add(op.id);
    ops.push({...op,code:actions.indexOf(op.action)});
  }
  const before=ops.map(o=>ops.reduce((bits,p,i)=>bits|(p.respond<o.invoke?1<<i:0),0));
  const all=(1<<n)-1,seen=new Set(),path=[];
  let explored=0,exhausted=false;
  function visit(done,s) {
    if(done===all)return s.every((v,i)=>v===final[i]);
    const key=done+":"+s.join(",");
    if(seen.has(key))return false;
    if(explored>=maxStates){exhausted=true;return false}
    explored++;seen.add(key);
    for(let i=0;i<n;i++){
      const bit=1<<i,o=ops[i];
      if((done&bit)||(before[i]&done)!==before[i])continue;
      const v=next[s[o.slot]][o.code];
      if((v!==s[o.slot])!==o.changed)continue;
      const t=s.slice();t[o.slot]=v;path.push(o.id);
      if(visit(done|bit,t))return true;
      path.pop();
      if(exhausted)return false;
    }
    return false;
  }
  if(visit(0,initial))return {status:"linearizable",order:path.slice(),explored};
  return {status:exhausted?"inconclusive":"not_linearizable",explored};
}

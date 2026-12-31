// Finite abstraction of physical admission, not a backend refinement proof.
// Four actors, four carriers, two domains. Domain caps are 1 and 2;
// the VM-wide physical cap is 2. Stopping work retains its physical lease.
const domains = [0, 0, 1, 1], caps = [1, 2], globalCap = 2;
const initial = () => domains.map(() => ({phase:'ready', mask:0}));
const key = s => JSON.stringify(s);
const active = a => a.mask !== 0;
function* actions() {
  for (let actor=0; actor<4; actor++) {
    for (let carrier=0; carrier<4; carrier++) yield {kind:'claim',actor,carrier};
    for (const kind of ['yield','suspend','wake','stop','exit','finish']) yield {kind,actor};
  }
}
function transition(s,a,mutant) {
  const x=s[a.actor], d=domains[a.actor], t=s.map(x=>({...x})), y=t[a.actor];
  switch(a.kind) {
    case 'claim': {
      const bit=1<<a.carrier;
      if (x.phase!=='ready' && !(mutant==='double-actor' && x.phase==='running')) return null;
      if (mutant!=='cross-domain' && domains[a.carrier]!==d) return null;
      if (mutant!=='double-carrier' && s.some(v=>v.mask&bit)) return null;
      if (mutant!=='global-cap' && s.filter(active).length>=globalCap) return null;
      if (mutant!=='domain-cap' && s.filter((v,i)=>active(v)&&domains[i]===d).length>=caps[d]) return null;
      y.phase='running'; y.mask|=bit; break;
    }
    case 'yield': case 'suspend': case 'finish':
      if(x.phase!=='running')return null;
      y.phase=a.kind==='yield'?'ready':a.kind==='suspend'?'waiting':'terminal'; y.mask=0; break;
    case 'wake':
      if(x.phase!=='waiting')return null;
      y.phase='ready'; break;
    case 'stop':
      if(x.phase==='running'){y.phase='stopping';if(mutant==='early-stop-release')y.mask=0;}
      else if(['ready','waiting'].includes(x.phase))y.phase='terminal';
      else return null;
      break;
    case 'exit':
      if(x.phase!=='stopping')return null;
      y.phase='terminal'; y.mask=0; break;
    default: throw Error('unknown action');
  }
  return t;
}
function invariant(s) {
  let used=0, count=0, per=[0,0];
  for(let i=0;i<s.length;i++){
    const a=s[i], mustHold=['running','stopping'].includes(a.phase);
    if(mustHold!==active(a))return 'physical lease lifetime';
    if(!active(a))continue;
    if((a.mask&(a.mask-1))!==0)return 'multiple carriers per actor';
    if(used&a.mask)return 'multiple actors per carrier';
    const carrier=Math.log2(a.mask);
    if(domains[carrier]!==domains[i])return 'cross-domain execution';
    used|=a.mask;count++;per[domains[i]]++;
  }
  if(count>globalCap)return 'global physical capacity';
  if(per.some((n,i)=>n>caps[i]))return 'domain physical capacity';
  return null;
}
export function explore(mutant=null){
  const start=initial(), queue=[{s:start,trace:[]}], seen=new Set([key(start)]);
  let transitions=0, denied=0, maxActive=0, allTerminal=0;
  for(let i=0;i<queue.length;i++){
    const {s,trace}=queue[i];maxActive=Math.max(maxActive,s.filter(active).length);
    if(s.every(a=>a.phase==='terminal'))allTerminal++;
    for(const a of actions()){
      const t=transition(s,a,mutant);
      if(!t){denied++;continue;}
      transitions++;
      const path=[...trace,a], violation=invariant(t);
      if(violation)return {violation,trace:path,states:seen.size,transitions};
      const k=key(t);if(!seen.has(k)){seen.add(k);queue.push({s:t,trace:path});}
    }
  }
  return {violation:null,states:seen.size,transitions,denied,maxActive,allTerminal};
}
export const mutants=['double-actor','cross-domain','double-carrier','global-cap','domain-cap','early-stop-release'];

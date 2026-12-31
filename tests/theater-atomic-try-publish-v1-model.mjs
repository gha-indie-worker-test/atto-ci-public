// Host-only model; atomic local nonblocking publication, not transport or blocking fanout.
function publishModel(){
 const MAX=3,CAP=2,init={seq:0,queues:[[],[]],sub:[true,true],authorized:true,control:0};
 const key=s=>JSON.stringify(s),set=(a,i,v)=>a.map((x,j)=>i===j?v:x), clone=s=>JSON.parse(JSON.stringify(s));
 function publish(s,mut="none"){
  const targets=s.sub.flatMap((b,i)=>b?[i]:[]);
  if(!s.authorized&&mut!=="ignoreGrant")return ["Denied",s];
  if(s.seq===MAX&&mut!=="wrap")return ["Exhausted",s];
  const full=targets.some(i=>s.queues[i].length===CAP);
  if(full&&mut==="advanceOnFull")return ["Full",{...s,seq:Math.min(MAX,s.seq+1)}];
  if(full&&mut==="partialOnFull"){
    const t=clone(s);for(let i of targets)if(t.queues[i].length<CAP)t.queues[i].push(s.seq+1);
    return ["Full",t];
  }
  if(full)return ["Full",s];
  const t=clone(s);t.seq=(s.seq+1)%(MAX+1);
  for(let i of targets)t.queues[i].push(t.seq);
  return ["Accepted",t];
 }
 function invariant(s){return s.seq>=0&&s.seq<=MAX&&s.control>=0&&s.control<=1&&s.queues.every((q,i)=>q.length<=CAP&&(s.sub[i]||q.length===0)&&q.every((v,j)=>v>0&&v<=s.seq&&(j===0||v>q[j-1])))}
 function check(s,[out,t]){
  if(!invariant(t))return false;
  const targets=s.sub.flatMap((b,i)=>b?[i]:[]);
  const expected=!s.authorized?"Denied":s.seq===MAX?"Exhausted":targets.some(i=>s.queues[i].length===CAP)?"Full":"Accepted";
  if(out!==expected)return false;
  if(out!=="Accepted")return key(s)===key(t);
  return t.seq===s.seq+1&&t.control===s.control&&key(t.sub)===key(s.sub)&&t.authorized===s.authorized&&t.queues.every((q,i)=>key(q)===key(s.sub[i]?[...s.queues[i],t.seq]:s.queues[i]));
 }
 function other(s){
  const r=[{...s,authorized:!s.authorized},{...s,control:1-s.control}];
  for(let i=0;i<2;i++){
    r.push({...s,sub:set(s.sub,i,!s.sub[i]),queues:set(s.queues,i,[])});
    if(s.queues[i].length)r.push({...s,queues:set(s.queues,i,s.queues[i].slice(1))});
  }return r;
 }
 const seen=new Set([key(init)]),todo=[init],counts={Accepted:0,Full:0,Denied:0,Exhausted:0},muts={advanceOnFull:0,partialOnFull:0,ignoreGrant:0,wrap:0};let transitions=0;
 for(let i=0;i<todo.length;i++){
  const s=todo[i],p=publish(s);
  if(!check(s,p))throw Error("publication invariant");
  counts[p[0]]++;
  for(const t of [p[1],...other(s)]){
    if(!invariant(t))throw Error("state invariant");
    transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
  }
  for(let m of Object.keys(muts))if(!check(s,publish(s,m)))muts[m]++;
 }
 for(const [m,n] of Object.entries(muts))if(!n)throw Error("undetected "+m);
 return {states:seen.size,transitions,publishOutcomes:counts,mutationWitnesses:muts};
}
console.log(JSON.stringify(publishModel(),null,2));

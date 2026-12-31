// Finite two-domain reference only, not production runtime or guest evidence.
// settle assumes independently established physical quiescence. Conditional
// drain requires delivery of terminal and settle events; rank is not scheduler fairness.
function verify(mutant='') {
 const initial={closed:[false,false],slots:[null,null],gen:[0,0]};
 const caps=[1,2], maxGen=2;
 const events=[];
 for(let d=0;d<2;d++){events.push({d,k:'close'});for(let w=0;w<=3;w++)events.push({d,k:'admit',w});for(let g=1;g<=maxGen;g++)for(const k of ['cancel','complete','settle'])events.push({d,k,g});}
 const key=s=>JSON.stringify(s), clone=s=>JSON.parse(key(s));
 const assert=(x,m)=>{if(!x)throw Error(m)};
 function step(s,e){const t=clone(s),d=e.d,x=t.slots[d];
  if(e.k==='close'){t.closed[d]=true;if(mutant==='cross-close')t.closed[1-d]=true;}
  else if(e.k==='admit'){if(!t.closed[d]&&!x&&t.gen[d]<maxGen&&e.w<=caps[d]){t.gen[d]++;t.slots[d]={g:t.gen[d],w:e.w,terminal:false};}}
  else if(x&&(x.g===e.g||mutant==='stale')){
   if(e.k==='cancel'||e.k==='complete'){if(!x.terminal){x.terminal=true;if(mutant==='early')t.slots[d]=null;}}
   else if(e.k==='settle'&&x.terminal)t.slots[d]=null;
  }return t;
 }
 const rank=(s,d)=>s.slots[d]?(s.slots[d].terminal?1:2):0;
 const view=(s,d)=>key([s.closed[d],s.gen[d],s.slots[d]]);
 const seen=new Set(), pending=[initial];let edges=0, peer=0, drain=0, stale=0;
 while(pending.length){const s=pending.pop(),id=key(s);if(seen.has(id))continue;seen.add(id);
  for(let d=0;d<2;d++){const x=s.slots[d];assert(!x||(x.g===s.gen[d]&&x.w>=0&&x.w<=caps[d]),'slot accounting');
   if(s.closed[d]&&x){const e={d,k:x.terminal?'settle':'cancel',g:x.g};assert(rank(step(s,e),d)===rank(s,d)-1,'conditional drain rank');drain++;}
  }
  for(const e of events){const t=step(s,e),d=e.d,x=s.slots[d];edges++;assert(view(s,1-d)===view(t,1-d),'cross-domain mutation');
   if(x&&e.g!==undefined&&e.g!==x.g){assert(key(s)===key(t),'stale event mutation');stale++;}
   if(x&&!x.terminal&&e.g===x.g&&['cancel','complete'].includes(e.k))assert(t.slots[d]?.w===x.w&&t.slots[d]?.terminal,'terminal released credit');
   if(s.closed[d]&&e.k==='admit')assert(key(s)===key(t),'admission after close');
   if(s.closed[1-d]&&s.slots[1-d]&&!s.closed[d]&&!x&&s.gen[d]<maxGen&&e.k==='admit'&&e.w<=caps[d]){assert(t.slots[d]?.w===e.w,'peer blocked by retained credit');peer++;}
   if(!seen.has(key(t)))pending.push(t);
  }
 }
 assert(peer>0&&drain>0&&stale>0,'vacuous exploration');
 return {states:seen.size,transitions:edges,independentAdmissions:peer,drainRankChecks:drain,staleChecks:stale};
}
const result=verify();
const negative=[];
for(const m of ['cross-close','stale','early']){
 let error;try{verify(m)}catch(e){error=e.message}
 if(!error)throw Error('mutant escaped '+m);
 negative.push([m,error]);
}
console.log(JSON.stringify({result,negative}));

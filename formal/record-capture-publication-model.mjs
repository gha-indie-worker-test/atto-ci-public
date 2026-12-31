// Conservative borrowed-capture publication model; not a production ownership proof.
function verifyCaptureTransactions(){
 const events=["readA","readB","moveA","moveB","borrowA","borrowB","releaseA","releaseB","switch","abort","publish"];
 const guards=["order","live","exclusive","domain","complete","abort","stale"];
 const initial={next:0,live:[true,true],exclusive:[false,false],generation:[0,0],domain:0,reads:[],aborted:false,published:false};
 let checked=0,success=0;const killed=new Map();
 const clone=s=>({...s,live:[...s.live],exclusive:[...s.exclusive],generation:[...s.generation],reads:s.reads.map(x=>({...x}))});
 function advance(s,e,omit=""){
  const n=clone(s); if(s.published)return n;
  const i=e.endsWith("A")?0:1;
  if(e.startsWith("read")){
   if((omit==="order"||s.next===i)&&(omit==="abort"||!s.aborted)&&(omit==="live"||s.live[i])&&(omit==="exclusive"||!s.exclusive[i])&&(omit==="domain"||s.domain===0)){
    n.reads.push({i,g:s.generation[i],domain:s.domain,valid:s.live[i]&&!s.exclusive[i]&&s.domain===0&&!s.aborted});n.next++;
   }
  }else if(e.startsWith("move")){n.live[i]=false;n.generation[i]++;}
  else if(e.startsWith("borrow")){n.exclusive[i]=true;n.generation[i]++;}
  else if(e.startsWith("release"))n.exclusive[i]=false;
  else if(e==="switch"){n.domain=1-n.domain;n.generation=n.generation.map(x=>x+1);}
  else if(e==="abort")n.aborted=true;
  else if(e==="publish"){
   if((omit==="complete"||s.next===2)&&(omit==="abort"||!s.aborted)&&(omit==="domain"||s.domain===0)&&(omit==="stale"||s.reads.every(x=>x.g===s.generation[x.i])))n.published=true;
  }
  return n;
 }
 function invariant(s){return !s.published||(!s.aborted&&s.domain===0&&s.reads.length===2&&s.reads.every((x,i)=>x.i===i&&x.valid&&x.domain===0&&x.g===s.generation[i]));}
 function walk(s,trace,depth){checked++;if(!invariant(s))throw Error("invalid publication "+trace.join("/"));if(s.published)success++;
  if(!depth||s.published)return;
  for(const e of events)walk(advance(s,e),[...trace,e],depth-1);
 }
 walk(initial,[],5);
 for(const g of guards){function find(s,t,d){if(!invariant(s)){killed.set(g,t.join("/"));return true;}if(!d||s.published)return false;return events.some(e=>find(advance(s,e,g),[...t,e],d-1));}find(initial,[],5);}
 if(killed.size!==guards.length)throw Error("surviving mutant "+guards.filter(g=>!killed.has(g)));
 return {checked,success,mutants:Object.fromEntries(killed),depth:5,evidence:"HOST_ONLY conservative borrowed-capture publication model"};
}
console.log(JSON.stringify(verifyCaptureTransactions()));

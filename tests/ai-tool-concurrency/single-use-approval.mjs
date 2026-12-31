// Finite-state reference for the TLA+ single-use approval CAS model.
function explore(cap,a,b,mutant=false){
  const start={used:0,version:0,token:true,locals:[0,1].map(()=>({phase:0,seenUsed:0,seenVersion:0,seenToken:false,result:null}))};
  const key=x=>JSON.stringify(x),q=[start],seen=new Set([key(start)]);
  let edges=0,terminal=0,retries=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];
    {
      const admitted=s.locals.filter(x=>x.result).length;
      const used=(s.locals[0].result?a:0)+(s.locals[1].result?b:0);
      if(used!==s.used||s.used>cap||admitted>1||s.token!==(admitted===0))throw Error("single-use approval invariant");
    }
    if(s.locals.every(x=>x.phase===2)){terminal++;continue;}
    for(let j=0;j<2;j++){
      if(s.locals[j].phase===2)continue;
      const t={used:s.used,version:s.version,token:s.token,locals:s.locals.map(x=>({...x}))};
      const l=t.locals[j],cost=j===0?a:b;
      if(l.phase===0){l.seenUsed=t.used;l.seenVersion=t.version;l.seenToken=t.token;l.phase=1;}
      else if(!mutant&&l.seenVersion!==t.version){l.phase=0;retries++;}
      else if(l.seenToken&&(mutant||t.token)&&cost>0&&cost<=cap-l.seenUsed){
        t.used+=cost;t.version++;t.token=false;l.phase=2;l.result=true;
      }else{l.phase=2;l.result=false;}
      edges++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);}
    }
  }
  return {states:seen.size,edges,terminal,retries};
}
let pairs=0,states=0,edges=0,terminal=0,retries=0;
for(let cap=0;cap<=10;cap++)for(let a=0;a<=10;a++)for(let b=0;b<=10;b++){
 const r=explore(cap,a,b);pairs++;states+=r.states;edges+=r.edges;terminal+=r.terminal;retries+=r.retries;
}
const result={pairs,states,edges,terminal,retries,violations:0};
if(pairs!==1331)throw Error("incomplete grid");
console.log(JSON.stringify(result));

// Negative control: the stale snapshot must not authorize a second commit.
let mutationDetected=false;
try{explore(10,6,6,true);}catch(e){if(e.message!=="single-use approval invariant")throw e;mutationDetected=true;}
if(!mutationDetected)throw Error("mutation survived");
console.log("stale admission mutation detected");

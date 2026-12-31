// Independent bounded checker for complete local RELIABLE histories; candidate profile, not runtime evidence.
function check_history(h,limit=200000){
  // Complete, finite histories; no trusted implementation linearization markers.
  const invalid=why=>({status:"INVALID",why});
  const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  const integer=x=>Number.isSafeInteger(x)&&x>=0;
  const fields=(x,ks)=>obj(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.prototype.hasOwnProperty.call(x,k));
  if(!fields(h,["capacity","subscribers","operations"])||!integer(h.capacity)||h.capacity<1||h.capacity>16||
     !Array.isArray(h.subscribers)||h.subscribers.length<1||h.subscribers.length>4||
     !Array.isArray(h.operations)||h.operations.length<1||h.operations.length>12||
     !integer(limit)||limit<1||limit>1000000)return invalid("bounds or shape");
  if(h.subscribers.some(x=>typeof x!=="string"||!/^[a-z][a-z0-9_]{0,31}$/.test(x))||new Set(h.subscribers).size!==h.subscribers.length)return invalid("subscriber identities");
  const ids=new Set(),times=new Set(),ops=h.operations;
  const kinds=["publish","read","unsubscribe","subscribe"];
  for(const o of ops){
    if(!fields(o,["id","start","end","kind","arg","result"])||typeof o.id!=="string"||!o.id||o.id.length>64||ids.has(o.id)||
       !integer(o.start)||!integer(o.end)||o.start>=o.end||times.has(o.start)||times.has(o.end)||!kinds.includes(o.kind))return invalid("operation identity or interval");
    ids.add(o.id);times.add(o.start);times.add(o.end);
    const a=o.arg,r=o.result;
    if(o.kind==="publish"){
      if(!fields(a,["value"])||typeof a.value!=="string"||a.value.length>128||!fields(r,["code","seq","count"])||
        !["OK","FULL","EMPTY"].includes(r.code)||!integer(r.seq)||!integer(r.count))return invalid("publish shape");
    }else{
      if(!fields(a,["subscriber","epoch"])||!h.subscribers.includes(a.subscriber)||!integer(a.epoch)||a.epoch<1)return invalid("subscription identity");
      if(o.kind==="read"){
        if(!fields(r,["code","seq","value"])||!["OK","EMPTY","STALE"].includes(r.code)||!integer(r.seq)||typeof r.value!=="string"||r.value.length>128)return invalid("read shape");
      }else if(!fields(r,["code"])||!["OK","STALE","ACTIVE"].includes(r.code))return invalid("membership result");
    }
  }
  const init={seq:0,subs:h.subscribers.map(()=>({epoch:1,active:true,q:[]}))};
  function apply(s,o){
    const n=JSON.parse(JSON.stringify(s));let expected;
    if(o.kind==="publish"){
      const active=n.subs.filter(a=>a.active);
      if(!active.length)expected={code:"EMPTY",seq:n.seq,count:0};
      else if(active.some(a=>a.q.length===h.capacity))expected={code:"FULL",seq:n.seq,count:0};
      else{n.seq++;for(const a of active)a.q.push({seq:n.seq,value:o.arg.value});expected={code:"OK",seq:n.seq,count:active.length};}
    }else{
      const a=n.subs[h.subscribers.indexOf(o.arg.subscriber)],epoch=o.arg.epoch;
      if(o.kind==="subscribe"){
        if(a.active)expected={code:"ACTIVE"};
        else if(epoch!==a.epoch+1)expected={code:"STALE"};
        else{a.epoch=epoch;a.active=true;expected={code:"OK"};}
      }else if(o.kind==="unsubscribe"){
        if(!a.active||a.epoch!==epoch)expected={code:"STALE"};
        else{a.active=false;a.q=[];expected={code:"OK"};}
      }else{
        if(!a.active||a.epoch!==epoch)expected={code:"STALE",seq:0,value:""};
        else if(!a.q.length)expected={code:"EMPTY",seq:0,value:""};
        else{const v=a.q.shift();expected={code:"OK",seq:v.seq,value:v.value};}
      }
    }
    return Object.keys(expected).every(k=>expected[k]===o.result[k])?n:null;
  }
  const prereq=ops.map(o=>ops.reduce((m,p,j)=>p.end<o.start?m|(1<<j):m,0)),all=(1<<ops.length)-1;
  let explored=0,exhausted=false;const seen=new Set();
  function dfs(s,mask,path){
    if(mask===all)return path;
    const k=mask+":"+JSON.stringify(s);
    if(seen.has(k))return null;
    if(explored>=limit){exhausted=true;return null;}
    explored++;seen.add(k);
    for(let i=0;i<ops.length;i++)if(!(mask&(1<<i))&&(mask&prereq[i])===prereq[i]){
      const n=apply(s,ops[i]);if(n){const p=dfs(n,mask|(1<<i),[...path,ops[i].id]);if(p)return p;}
      if(exhausted)return null;
    }
    return null;
  }
  const witness=dfs(init,0,[]);
  return witness?{status:"LINEARIZABLE",witness,explored}:{status:exhausted?"INCONCLUSIVE":"NONLINEARIZABLE",explored};
}
function tests(){
  const pub=(id,start,end,value,code,seq,count)=>({id,start,end,kind:"publish",arg:{value},result:{code,seq,count}});
  const read=(id,start,end,subscriber,epoch,code,seq=0,value="")=>({id,start,end,kind:"read",arg:{subscriber,epoch},result:{code,seq,value}});
  const sub=(id,start,end,kind,subscriber,epoch,code)=>({id,start,end,kind,arg:{subscriber,epoch},result:{code}});
  const h=(...operations)=>({capacity:1,subscribers:["a","b"],operations});
  const cases=[
    ["overlap reverse order",h(pub("p",0,5,"x","FULL",1,0),pub("q",1,4,"y","OK",1,2),read("r",6,7,"a",1,"OK",1,"y")),"LINEARIZABLE"],
    ["partial fanout",h(pub("p",0,1,"x","OK",1,2),read("a",2,3,"a",1,"OK",1,"x"),pub("q",4,5,"y","FULL",1,0),read("b",6,7,"a",1,"OK",2,"y")),"NONLINEARIZABLE"],
    ["full sequence leak",h(pub("p",0,1,"x","OK",1,2),pub("q",2,3,"y","FULL",2,0)),"NONLINEARIZABLE"],
    ["stale read",h(sub("u",0,1,"unsubscribe","a",1,"OK"),sub("s",2,3,"subscribe","a",2,"OK"),pub("p",4,5,"x","OK",1,2),read("r",6,7,"a",1,"OK",1,"x")),"NONLINEARIZABLE"],
    ["stale read denied",h(sub("u",0,1,"unsubscribe","a",1,"OK"),sub("s",2,3,"subscribe","a",2,"OK"),pub("p",4,5,"x","OK",1,2),read("r",6,7,"a",1,"STALE"),read("z",8,9,"a",2,"OK",1,"x")),"LINEARIZABLE"],
    ["real time violation",h(pub("p",0,1,"x","FULL",1,0),pub("q",2,3,"y","OK",1,2)),"NONLINEARIZABLE"],
    ["duplicate delivery",h(pub("p",0,1,"x","OK",1,2),read("r",2,3,"a",1,"OK",1,"x"),read("z",4,5,"a",1,"OK",1,"x")),"NONLINEARIZABLE"],
    ["wrong value",h(pub("p",0,1,"x","OK",1,2),read("r",2,3,"a",1,"OK",1,"z")),"NONLINEARIZABLE"],
    ["retirement clears data",h(pub("p",0,1,"x","OK",1,2),sub("u",2,3,"unsubscribe","a",1,"OK"),sub("s",4,5,"subscribe","a",2,"OK"),read("r",6,7,"a",2,"EMPTY")),"LINEARIZABLE"],
    ["empty fanout",h(sub("u",0,1,"unsubscribe","a",1,"OK"),sub("v",2,3,"unsubscribe","b",1,"OK"),pub("p",4,5,"x","EMPTY",0,0)),"LINEARIZABLE"],
    ["duplicate timestamp",h(pub("p",0,1,"x","OK",1,2),pub("q",1,3,"y","FULL",1,0)),"INVALID"],
    ["incomplete interval",h(pub("p",0,0,"x","OK",1,2)),"INVALID"],
    ["empty history",h(),"INVALID"],
    ["unknown field",{...h(pub("p",0,1,"x","OK",1,2)),certificate:true},"INVALID"]
  ];
  for(const [name,trace,expect] of cases){const r=check_history(trace);if(r.status!==expect)throw Error(name+" "+JSON.stringify(r));}
  const budget=check_history(cases[0][1],1);if(budget.status!=="INCONCLUSIVE")throw Error("budget promoted");
  // Exhaustively cross-check overlapping publishes against the independent
  // combinatorial fact that exactly one succeeds and receives sequence one.
  let combinations=0;
  for(let n=2;n<=4;n++)for(let mask=0;mask<(1<<n);mask++){
    const trace=h(...Array.from({length:n},(_,i)=>pub("p"+i,i,n+i,"v"+i,(mask&(1<<i))?"OK":"FULL",1,(mask&(1<<i))?2:0)));
    const expected=(mask!==0&&(mask&(mask-1))===0)?"LINEARIZABLE":"NONLINEARIZABLE";
    if(check_history(trace).status!==expected)throw Error("enumeration mismatch "+n+" "+mask);
    combinations++;
  }
  return {named:cases.length+1,combinations,total:cases.length+1+combinations,evidence:"SYNTHETIC_HISTORY_CHECKER_ONLY"};
}
export { check_history, tests };

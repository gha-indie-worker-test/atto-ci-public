// Synthetic bounded reference captures from an empty ledger. Sequence/count checks do not establish runtime completeness or authenticity.
function checkCapture(c,limit=100000){
  const invalid=reason=>({status:"INVALID",reason});
  const nat=x=>Number.isSafeInteger(x)&&x>=0;
  const id=x=>typeof x==="string"&&x.length>0&&x.length<=128;
  if(!c||c.schema!=="atto.physical-receipt-capture.v2"||!id(c.ledger)||!nat(c.capacity)||!nat(c.eventCount)||!Array.isArray(c.events)||!nat(limit)||limit===0||typeof c.sealed!=="boolean")return invalid("envelope");
  if(c.eventCount!==c.events.length)return invalid("event count mismatch");
  if(c.events.length>32)return {status:"INCONCLUSIVE",reason:"event bound"};
  const operations=new Map();
  for(let i=0;i<c.events.length;i++){
    const e=c.events[i];
    if(!e||e.seq!==i+1||e.ledger!==c.ledger||!id(e.op))return invalid("sequence or ledger mismatch");
    if(e.type==="invoke"){
      if(operations.has(e.op)||!["reserve","pin","unpin","retire","release","settle"].includes(e.kind)||!id(e.slot)||!id(e.owner)||!nat(e.generation)||!nat(e.charge)||e.charge===0)return invalid("invocation");
      if(["pin","unpin"].includes(e.kind)?!id(e.pin):e.pin!==undefined)return invalid("pin identity");
      operations.set(e.op,{kind:e.kind,slot:e.slot,owner:e.owner,generation:e.generation,charge:e.charge,pin:e.pin,op:e.op,start:e.seq});
    }else if(e.type==="return"){
      const o=operations.get(e.op);
      if(!o||o.end!==undefined||typeof e.ok!=="boolean")return invalid("response");
      o.end=e.seq;o.ok=e.ok;
    }else return invalid("event type");
  }
  const h=[...operations.values()],n=h.length;
  if(n>16)return {status:"INCONCLUSIVE",reason:"operation bound"};
  const pending=h.filter(o=>o.end===undefined).length;
  const completeMask=h.reduce((m,o,i)=>o.end!==undefined?m|(1<<i):m,0);
  const prev=h.map(o=>h.reduce((m,p,i)=>p.end!==undefined&&p.end<o.start?m|(1<<i):m,0));
  const slots=[...new Set(h.map(o=>o.slot))].sort(),idx=new Map(slots.map((s,i)=>[s,i]));
  let explored=0;const dead=new Set();
  function step(state,o){
    const j=idx.get(o.slot),r=state.slots[j],same=r&&r.owner===o.owner&&r.generation===o.generation&&r.charge===o.charge;
    let next=null,available=state.available;
    if(o.kind==="reserve"&&(!r||r.phase==="settled"&&o.generation>r.generation)&&available>=o.charge){
      next={owner:o.owner,generation:o.generation,charge:o.charge,phase:"active",live:[],used:[]};available-=o.charge;
    }else if(same){
      if(o.kind==="pin"&&r.phase==="active"&&!r.used.includes(o.pin))next={...r,live:[...r.live,o.pin].sort(),used:[...r.used,o.pin].sort()};
      if(o.kind==="unpin"&&r.live.includes(o.pin)&&["active","retiring"].includes(r.phase))next={...r,live:r.live.filter(p=>p!==o.pin)};
      if(o.kind==="retire"&&r.phase==="active")next={...r,phase:"retiring"};
      if(o.kind==="release"&&r.phase==="retiring"&&r.live.length===0)next={...r,phase:"released"};
      if(o.kind==="settle"&&r.phase==="released"){next={...r,phase:"settled"};available+=r.charge;}
    }
    const ok=next!==null;
    if(o.end!==undefined&&o.ok!==ok)return null;
    if(!next)return {state,ok};
    const a=state.slots.slice();a[j]=next;
    if(available<0||available>c.capacity||a.reduce((v,t)=>v+(t&&t.phase!=="settled"?t.charge:0),available)!==c.capacity)throw Error("conservation");
    return {state:{slots:a,available},ok};
  }
  function visit(mask,state,witness){
    if((mask&completeMask)===completeMask)return {status:"LINEARIZABLE",witness};
    const key=JSON.stringify([mask,state]);
    if(dead.has(key))return null;
    if(explored>=limit)return {status:"INCONCLUSIVE",reason:"search budget"};
    explored++;
    for(let i=0;i<n;i++)if(!(mask&(1<<i))&&(prev[i]&mask)===prev[i]){
      const o=h[i],r=step(state,o);
      if(!r)continue;
      const found=visit(mask|(1<<i),r.state,[...witness,{op:o.op,ok:r.ok,assumed:o.end===undefined}]);
      if(found)return found;
    }
    dead.add(key);return null;
  }
  const result=visit(0,{slots:slots.map(()=>null),available:c.capacity},[])??{status:"NOT_LINEARIZABLE"};
  if(result.status==="LINEARIZABLE"&&(!c.sealed||pending>0))return {...result,status:"INCONCLUSIVE",reason:"unsealed or pending capture",prefixLinearizable:true,pending,explored};
  return {...result,pending,explored};
}
export { checkCapture };

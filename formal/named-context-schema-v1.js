// Bounded reference model: schema validation, lexical capture, cleanup and ABI slot order.
// Not compiler refinement or production ownership proof.
function verifyNamedSchema(){
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const schema=[{name:"a",type:"int"},{name:"b",type:"bool"},{name:"c",type:"int"}];
  const names=["a","b","c","foreign",null],types=["int","bool"];
  const options=names.flatMap(name=>types.map(type=>({name,type})));
  const validate=(s,a,mut="")=>{
    if(new Set(s.map(p=>p.name)).size!==s.length)return null;
    const byName=new Map(s.map((p,i)=>[p.name,i]));
    const named=a.some(x=>x.name!==null);
    if(a.length!==s.length && mut!=="arity")return null;
    if(named&&a.some(x=>x.name===null)&&mut!=="mixed")return null;
    const seen=new Set(),plan=[];
    for(let i=0;i<a.length;i++){
      const x=a[i],slot=named&&x.name!==null?byName.get(x.name):i;
      if(slot===undefined||slot>=s.length)return null;
      if(seen.has(slot)&&mut!=="duplicate")return null;
      if(s[slot].type!==x.type&&mut!=="type")return null;
      seen.add(slot);plan.push(slot);
    }
    if(seen.size!==s.length&&mut!=="duplicate"&&mut!=="arity")return null;
    return plan;
  };
  const oracle=(s,a)=>{
    if(a.length!==s.length||s.some((p,i)=>s.slice(0,i).some(q=>q.name===p.name)))return null;
    if(a.every(x=>x.name===null))return a.every((x,i)=>x.type===s[i].type)?a.map((_,i)=>i):null;
    if(a.some(x=>x.name===null))return null;
    if(!s.every(p=>a.filter(x=>x.name===p.name&&x.type===p.type).length===1))return null;
    return a.map(x=>s.findIndex(p=>p.name===x.name));
  };
  function* sequences(n){if(n===0){yield [];return;}for(const x of options)for(const rest of sequences(n-1))yield [x,...rest];}
  let cases=0,accepted=0,rejected=0,traceCases=0;
  function trace(plan,fail,mut=""){
    if(plan===null)return {events:[],outputs:null};
    const events=[],slots=[],acquired=[];
    for(let i=0;i<plan.length;i++){
      events.push("eval:"+i);
      if(i===fail){
        events.push("failure:"+i);
        for(const j of (mut==="forward_cleanup"?acquired:[...acquired].reverse()))events.push("drop:"+j);
        if(mut==="evaluate_after_failure"&&i+1<plan.length)events.push("eval:"+(i+1));
        return {events,outputs:null};
      }
      acquired.push(i);slots[mut==="wrong_slots"?i:plan[i]]=100+i;
    }
    events.push("invoke:first","invoke:second");
    return {events,outputs:[slots,slots]};
  }
  function referenceTrace(plan,fail){
    if(plan===null)return {events:[],outputs:null};
    const limit=fail===null?plan.length:fail+1;
    const events=Array.from({length:limit},(_,i)=>"eval:"+i);
    if(fail!==null)return {events:[...events,"failure:"+fail,...Array.from({length:fail},(_,i)=>"drop:"+(fail-1-i))],outputs:null};
    const slots=Array.from({length:plan.length},(_,slot)=>100+plan.indexOf(slot));
    return {events:[...events,"invoke:first","invoke:second"],outputs:[slots,slots]};
  }
  for(const s of [[],schema.slice(0,1),schema.slice(0,2),schema,[schema[0],schema[0]]]){
    for(let n=0;n<=4;n++)for(const a of sequences(n)){
      const want=oracle(s,a),got=validate(s,a);
      if(!equal(want,got))throw Error("schema disagreement "+JSON.stringify({s,a,want,got}));
      cases++;
      if(want===null){rejected++;if(!equal(trace(got,null),{events:[],outputs:null}))throw Error("invalid source evaluated");}
      else{accepted++;for(const fail of [null,...want.map((_,i)=>i)]){traceCases++;if(!equal(trace(got,fail),referenceTrace(want,fail)))throw Error("trace disagreement");}}
    }
  }
  const bad=[
    ["arity",schema,[{name:"a",type:"int"}]],
    ["mixed",schema,[{name:"a",type:"int"},{name:null,type:"bool"},{name:"c",type:"int"}]],
    ["duplicate",schema,[{name:"a",type:"int"},{name:"b",type:"bool"},{name:"a",type:"int"}]],
    ["type",schema,[{name:"a",type:"bool"},{name:"b",type:"bool"},{name:"c",type:"int"}]]
  ];
  for(const [m,s,a] of bad)if(equal(validate(s,a,m),oracle(s,a)))throw Error("schema mutant survived "+m);
  const traceBad=[["forward_cleanup",[2,1,0],2],["evaluate_after_failure",[2,1,0],0],["wrong_slots",[2,1,0],null]];
  for(const [m,p,f] of traceBad)if(equal(trace(p,f,m),referenceTrace(p,f)))throw Error("trace mutant survived "+m);
  // 5 schemas x (1 + 10 + 100 + 1000 + 10000) actual lists;
  // valid counts 1, 2, 3, 7, 0 (all positional plus n! named).
  if(cases!==55555||accepted!==13||rejected!==55542||traceCases!==42)throw Error("incomplete traversal "+JSON.stringify({cases,accepted,rejected,traceCases}));
  return {cases,accepted,rejected,traceCases,rejectedMutants:bad.length+traceBad.length};
}
console.log(JSON.stringify(verifyNamedSchema()));

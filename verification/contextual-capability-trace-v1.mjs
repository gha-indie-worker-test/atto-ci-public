// Candidate typed contextual allocator event checker, not a compiler or runtime proof.
export function verifyTrace(trace, contract) {
  // One actor-local allocator, fixed typed layout, one generation. No implicit
  // authority acquisition. A receipt is valid only for the recorded events;
  // trace provenance and instrumentation completeness are separate obligations.
  if(!contract||typeof contract!=="object")return {ok:false,index:-1,reason:"contract"};
  const {owner,arena,generation,region,quota,size,alignment,fields}=contract;
  const integer=x=>Number.isSafeInteger(x)&&x>=0;
  const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
  const deny=(index,reason)=>({ok:false,index,reason});
  if(!Array.isArray(trace)||trace.length>4096||![owner,arena,region].every(id)||
      ![generation,quota,size,alignment,fields].every(integer)||size===0||fields===0||fields>64||
      alignment===0||!Number.isInteger(Math.log2(alignment))||size%alignment!==0)return deny(-1,"contract");
  const shape={
    bind:["factory","owner","arena","generation","region"],drop:["factory"],
    reserve:["factory","storage","arena","size","alignment"],begin:["storage"],init:["storage","field"],
    publish:["storage"],abort:["storage"],destroy:["storage"],cleanup:["storage","field"],
    release:["storage"],retire:[],close:[]
  };
  const factories=new Set(),usedFactories=new Set(),storage=new Map();
  let charged=0,reserved=0,released=0,published=0,mode="open";
  for(let i=0;i<trace.length;i++){
    const e=trace[i];
    if(!e||typeof e!=="object"||typeof e.op!=="string"||!Object.hasOwn(shape,e.op)||
       Object.keys(e).sort().join(",")!==["op",...shape[e.op]].sort().join(","))return deny(i,"event shape");
    const s=storage.get(e.storage);
    switch(e.op){
      case "bind":
        if(mode!=="open"||!id(e.factory)||usedFactories.has(e.factory)||
           e.owner!==owner||e.arena!==arena||e.generation!==generation||e.region!==region)return deny(i,"capture authority");
        factories.add(e.factory);usedFactories.add(e.factory);break;
      case "drop":
        if(!factories.has(e.factory)||[...storage.values()].some(x=>x.factory===e.factory&&x.phase!=="released"))return deny(i,"live loan");
        factories.delete(e.factory);break;
      case "reserve":
        if(mode!=="open"||!factories.has(e.factory)||!id(e.storage)||storage.has(e.storage)||
           e.arena!==arena||e.size!==size||e.alignment!==alignment||size>quota-charged)return deny(i,"reservation authority/layout/quota");
        storage.set(e.storage,{factory:e.factory,phase:"reserved",count:0});charged+=size;reserved++;break;
      case "begin":
        if(mode!=="open"||s?.phase!=="reserved")return deny(i,"begin phase");
        s.phase="initializing";break;
      case "init":
        if(mode!=="open"||s?.phase!=="initializing"||e.field!==s.count||s.count>=fields)return deny(i,"initialization order");
        s.count++;break;
      case "publish":
        if(mode!=="open"||s?.phase!=="initializing"||s.count!==fields)return deny(i,"publication phase");
        s.phase="live";published++;break;
      case "abort":
        if(!s||!["reserved","initializing"].includes(s.phase))return deny(i,"abort phase");
        s.phase="cleaning";break;
      case "destroy":
        if(s?.phase!=="live")return deny(i,"destroy phase");
        s.phase="cleaning";break;
      case "cleanup":
        if(s?.phase!=="cleaning"||s.count===0||e.field!==s.count-1)return deny(i,"reverse cleanup");
        s.count--;break;
      case "release":
        if(s?.phase!=="cleaning"||s.count!==0)return deny(i,"release phase");
        s.phase="released";charged-=size;released++;break;
      case "retire":
        if(mode!=="open")return deny(i,"retirement phase");mode="retiring";break;
      case "close":
        if(mode==="closed"||factories.size||charged!==0)return deny(i,"closure with live authority");
        mode="closed";break;
    }
    if(charged<0||charged>quota||charged!==(reserved-released)*size)return deny(i,"ledger");
  }
  if(mode!=="closed"||factories.size||charged||reserved!==released)return deny(trace.length,"incomplete trace");
  return {ok:true,reserved,released,published};
}
export function selfTest(){
 const contract={owner:"actorA",arena:"heapA",generation:7,region:"r0",quota:32,size:16,alignment:8,fields:3};
 const bind=factory=>({op:"bind",factory,owner:contract.owner,arena:contract.arena,generation:contract.generation,region:contract.region});
 const reserve=(factory,storage)=>({op:"reserve",factory,storage,arena:contract.arena,size:16,alignment:8});
 const op=(op,storage)=>({op,storage});
 const field=(op,storage,field)=>({op,storage,field});
 const finish=(storage,count,success)=>[
   op("begin",storage),...Array.from({length:count},(_,i)=>field("init",storage,i)),
   ...(success?[op("publish",storage),op("destroy",storage)]:[op("abort",storage)]),
   ...Array.from({length:count},(_,i)=>field("cleanup",storage,count-i-1)),op("release",storage)
 ];
 const valid=[[bind("a"),{op:"drop",factory:"a"},{op:"close"}]];
 for(let a=0;a<=3;a++)for(let b=0;b<=3;b++)for(const order of [[0,1],[1,0]])for(const retire of [false,true]){
   const trace=[bind("a"),bind("b"),reserve("a","x"),reserve("b","y")];
   for(const j of order)trace.push(...finish(j===0?"x":"y",j===0?a:b,(j===0?a:b)===3));
   if(retire)trace.push({op:"retire"});
   trace.push({op:"drop",factory:"a"},{op:"drop",factory:"b"},{op:"close"});valid.push(trace);
 }
 // Retirement while storage is initializing is drained rather than published.
 valid.push([bind("a"),reserve("a","x"),op("begin","x"),field("init","x",0),{op:"retire"},op("abort","x"),field("cleanup","x",0),op("release","x"),{op:"drop",factory:"a"},{op:"close"}]);
 const bad=[];
 for(const t of valid)if(!verifyTrace(t,contract).ok)throw Error(JSON.stringify(verifyTrace(t,contract)));
 const full=[bind("a"),reserve("a","x"),...finish("x",3,true),{op:"drop",factory:"a"},{op:"close"}];
 const mutate=(name,fn)=>{const t=JSON.parse(JSON.stringify(full));fn(t);bad.push([name,t])};
 mutate("foreign owner",t=>t[0].owner="actorB");mutate("stale generation",t=>t[0].generation=6);
 mutate("escaped region",t=>t[0].region="r1");mutate("fallback",t=>t[1].arena="heapB");
 mutate("wrong alignment",t=>t[1].alignment=16);mutate("wrong size",t=>t[1].size=8);
 mutate("early publication",t=>t.splice(5,1));mutate("duplicate initialization",t=>t[4].field=0);
 mutate("wrong drop order",t=>t[8].field=0);mutate("skip drop",t=>t.splice(9,1));
 mutate("double release",t=>t.splice(12,0,op("release","x")));mutate("early close",t=>t.splice(2,0,{op:"close"}));
 mutate("retired reserve",t=>t.splice(1,0,{op:"retire"}));mutate("retired publish",t=>t.splice(6,0,{op:"retire"}));
 mutate("drop live loan",t=>t.splice(2,0,{op:"drop",factory:"a"}));mutate("missing closure",t=>t.pop());
 mutate("unexpected transfer",t=>t.splice(1,0,{op:"send",factory:"a"}));mutate("unknown event field",t=>t[0].extra=true);
 bad.push(["quota",[bind("a"),reserve("a","x"),reserve("a","y"),reserve("a","z")]]);
 const outcomes=bad.map(([name,t])=>({name,...verifyTrace(t,contract)}));
 if(outcomes.some(x=>x.ok))throw Error(JSON.stringify(outcomes));
 return {accepted:valid.length,rejected:bad.length,outcomes};
}

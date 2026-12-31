// SOURCE_FREE_MODEL_ONLY: finite two-context, single-frame abstraction.
// No host allocation, compiled guest, scheduler race or compiler refinement claim.
// Recovery handlers modeled as always declining; no fallback values or nested frames.
function verifyCleanupModel() {
  const assert=(v,m)=>{if(!v)throw Error(m)};
  const fresh=()=>({g:0,p:0,r:"",cause:0,catchFound:false,pins:0,charge:0});
  const initial=[fresh(),fresh()];
  const key=s=>JSON.stringify(s);
  // Phases: 0 free, 1 running, 2 parked, 3 search, 4 unwind, 5 terminal.
  // Registration alphabet: d defer, r recover. Uppercase means already invoked.
  const budget=6, reserve=3, maxGeneration=2;
  const seen=new Set([key(initial)]), queue=[initial];
  let attempts=0, accepted=0, denied=0, peak=0;
  function check(s) {
    const charged=s.reduce((a,x)=>a+x.charge,0);
    assert(charged<=budget,"aggregate budget"); peak=Math.max(peak,charged);
    for(const x of s) {
      assert(x.charge===(x.p===0?0:reserve),"charge through physical retirement");
      assert(x.r.length<=2,"record bound");
      assert(x.p!==0 || (!x.r && x.pins===0),"free storage retained");
      assert(x.p!==5 || !x.r,"terminal retains cleanup");
      assert(x.p!==3 || x.cause===1,"search for ordinary throw only");
      assert(!x.catchFound || x.cause===1,"catch only ordinary throw");
      assert(!x.r.includes("R") || (x.p===4&&(x.cause===1||x.cause===2)&&!x.catchFound),"recover precedence");
    }
  }
  function transition(s,i,g,op) {
    const x=s[i], n={...x};
    if(op==="admit") {
      if(x.p!==0||g!==x.g||x.g===maxGeneration||s.reduce((a,b)=>a+b.charge,0)+reserve>budget)return null;
      Object.assign(n,fresh(),{g:g+1,p:1,charge:reserve});
    } else {
      if(x.p===0||x.g!==g)return null;
      switch(op){
        case "defer":case "recover":
          if(x.p!==1||x.r.length===2)return null;
          n.r+=op[0];break;
        case "park":if(x.p!==1)return null;n.p=2;break;
        case "resume":if(x.p!==2)return null;n.p=1;break;
        case "pin":if(x.p!==1||x.pins)return null;n.pins=1;break;
        case "unpin":if(!x.pins)return null;n.pins=0;break;
        case "throw":case "raise":case "panic":case "cancel":case "return":
          if(x.p!==1&&!(x.p===2&&op==="cancel"))return null;
          n.cause=["return","throw","raise","panic","cancel"].indexOf(op);
          n.p=op==="throw"?3:4;break;
        case "catch":case "unhandled":
          if(x.p!==3)return null;n.p=4;n.catchFound=op==="catch";break;
        case "invoke":{
          if(x.p!==4)return null;
          // Single lexical frame: all defers precede any recover, each LIFO.
          if(x.r.includes("D")||x.r.includes("R"))return null;
          let j=x.r.lastIndexOf("d");
          if(j<0 && !x.catchFound&&(x.cause===1||x.cause===2))j=x.r.lastIndexOf("r");
          if(j<0)return null;
          n.r=x.r.slice(0,j)+x.r[j].toUpperCase()+x.r.slice(j+1);break;
        }
        case "destroy":{
          if(x.p!==4)return null;
          let j=x.r.lastIndexOf("D");
          if(j<0)j=x.r.lastIndexOf("R");
          if(j<0&&(x.catchFound||!(x.cause===1||x.cause===2))&&!x.r.includes("d")&&!x.r.includes("D"))j=x.r.lastIndexOf("r");
          if(j<0)return null;
          n.r=x.r.slice(0,j)+x.r.slice(j+1);break;
        }
        case "terminal":if(x.p!==4||x.r)return null;n.p=5;break;
        case "release":if(x.p!==5||x.pins)return null;Object.assign(n,fresh(),{g:x.g});break;
        default:throw Error("unknown op");
      }
    }
    const t=s.slice();t[i]=n;return t;
  }
  const ops=["admit","defer","recover","park","resume","pin","unpin","throw","raise","panic","cancel","return","catch","unhandled","invoke","destroy","terminal","release"];
  for(let k=0;k<queue.length;k++){
    const s=queue[k];check(s);
    for(let i=0;i<2;i++)for(let g=0;g<=maxGeneration;g++)for(const op of ops){
      attempts++;const t=transition(s,i,g,op);
      if(!t){denied++;continue}
      accepted++;check(t);assert(key(t[1-i])===key(s[1-i]),"sibling mutation");
      assert(g===s[i].g,"stale ticket accepted");
      if(op==="release")assert(s[i].p===5&&!s[i].pins&&!s[i].r,"premature refund");
      if(op==="invoke"){
        assert(t[i].r.length===s[i].r.length&&t[i].r!==s[i].r,"invocation not one-shot");
        assert(!/[DR]/.test(s[i].r),"handler invoked before prior capture destruction");
        const j=s[i].r.lastIndexOf("d")>=0?s[i].r.lastIndexOf("d"):s[i].r.lastIndexOf("r");
        assert(j>=0 && t[i].r[j]===s[i].r[j].toUpperCase(),"LIFO order");
      }
      if(op==="catch"||op==="unhandled")assert(t[i].r===s[i].r,"search discarded capture");
      const h=key(t);if(!seen.has(h)){seen.add(h);queue.push(t)}
    }
  }
  // Independent targeted negative controls, including mutations of the invariant.
  let controls=0;
  function reject(s,i,g,op){assert(transition(s,i,g,op)===null,"negative control "+op);controls++}
  let s=transition(initial,0,0,"admit");s=transition(s,0,1,"recover");s=transition(s,0,1,"throw");
  reject(s,0,1,"invoke");reject(s,0,1,"release");reject(s,0,0,"catch");
  s=transition(s,0,1,"catch");reject(s,0,1,"invoke");
  s=transition(s,0,1,"destroy");s=transition(s,0,1,"terminal");s=transition(s,0,1,"release");s=transition(s,0,1,"admit");reject(s,0,1,"park");
  for(const bad of [{...s[0],charge:0},{...s[0],p:0,r:"r"},{...s[0],p:4,r:"R",cause:3}]){
    let rejected=false;try{check([bad,fresh()])}catch{rejected=true}assert(rejected,"mutant survived");controls++;
  }
  return {states:seen.size,attempts,accepted,denied,peak,negative_controls:controls};
}
console.log(JSON.stringify(verifyCleanupModel()));

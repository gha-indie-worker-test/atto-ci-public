// Host-only finite transition model; does not execute Atto or prove backend refinement.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyControllerModel(mutation = "") {
  const actions = ["begin","init_a","init_b","publish","fail","read","end_read","write_loan","end_write","write","move","drop"];
  function next(s, action) {
    const t = {...s};
    switch (action) {
      case "begin": if (s.phase !== "fresh") return null; t.phase="building"; break;
      case "init_a": case "init_b": {
        const bit=action==="init_a"?1:2;
        if(s.phase!=="building" || (s.mask&bit)) return null;
        t.mask|=bit; break;
      }
      case "publish": if(s.phase!=="building" || (s.mask!==3 && mutation!=="partial_publish")) return null; t.phase="live";break;
      case "fail": if(s.phase!=="building") return null; t.phase="retired";t.cleaned=s.mask;break;
      case "read": if(s.phase!=="live" || s.writer || s.readers===2) return null;t.readers++;break;
      case "end_read": if(s.phase!=="live" || !s.readers)return null;t.readers--;break;
      case "write_loan": if(s.phase!=="live" || s.writer || (!s.writable && mutation!=="readonly_writer") || (s.readers && mutation!=="alias_writer"))return null;t.writer=true;break;
      case "end_write": if(s.phase!=="live" || !s.writer)return null;t.writer=false;break;
      case "write": if(s.phase!=="live" || !s.writer)return null;break;
      case "move": if(s.phase!=="live" || s.owner===1 || ((s.readers || s.writer) && mutation!=="move_live_loan"))return null;t.owner=1;break;
      case "drop": if(s.phase!=="live" || ((s.readers || s.writer) && mutation!=="drop_live_loan"))return null;t.phase="retired";t.cleaned=s.mask;break;
      default: throw Error("unknown transition");
    }
    return t;
  }
  function invariant(s) {
    if(s.phase==="live" && s.mask!==3)throw Error("partial publication");
    if(s.writer && (!s.writable || s.readers))throw Error("exclusive loan violation");
    if(s.phase!=="live" && (s.readers || s.writer))throw Error("loan outside live object");
    if(s.phase==="retired" && s.cleaned!==s.mask)throw Error("wrong cleanup");
    if(s.phase!=="retired" && s.cleaned!==0)throw Error("premature cleanup");
  }
  const queue=[false,true].map(writable=>({phase:"fresh",mask:0,cleaned:0,readers:0,writer:false,owner:0,writable}));
  const seen=new Set(queue.map(x=>JSON.stringify(x)));
  let edges=0,rejections=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i]; invariant(s);
    for(const a of actions){
      const t=next(s,a);
      if(!t){rejections++;continue;}
      edges++; invariant(t);
      if(a==="move" && (s.readers||s.writer))throw Error("move with live loan");
      if(s.phase==="retired")throw Error("retired instance reused");
      if(a==="fail" || a==="drop"){
        if(t.cleaned!==s.mask || t.phase!=="retired")throw Error("incomplete cleanup");
      }
      const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push(t);}
    }
  }
  return {states:seen.size,edges,rejections};
}

test('exhaust all reachable model states and transitions',()=>{
  assert.deepEqual(verifyControllerModel(),{"states":34,"edges":48,"rejections":360});
});
test('five semantic mutations are independently detected',()=>{
  assert.throws(()=>verifyControllerModel("partial_publish"), /partial publication/);
  assert.throws(()=>verifyControllerModel("readonly_writer"), /exclusive loan violation/);
  assert.throws(()=>verifyControllerModel("alias_writer"), /exclusive loan violation/);
  assert.throws(()=>verifyControllerModel("move_live_loan"), /move with live loan/);
  assert.throws(()=>verifyControllerModel("drop_live_loan"), /loan outside live object/);
});

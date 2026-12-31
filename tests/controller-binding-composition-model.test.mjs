// Host-only model, not a proof of production compiler refinement.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyBindingComposition(fault = "") {
  // Two abstract object identities; binding is fixed or replaceable, referent read-only or writable.
  const actions=["read","write","rebind","read_loan","end_read","mut_loan","end_mut","move","old_read","old_write","drop"];
  let states=0,edges=0,rejects=0;
  for(const rebindable of [false,true]) for(const writable of [false,true]){
    const seed={live:true,id:0,readers:0,writer:false,retired:0,moved:0};
    const queue=[seed], seen=new Set([JSON.stringify(seed)]);
    for(let i=0;i<queue.length;i++){
      const s=queue[i]; states++;
      for(const a of actions){
        const t={...s};let allowed=false;
        const idle=!s.readers&&!s.writer, bit=1<<s.id;
        switch(a){
          case "read": allowed=s.live&&!s.writer;break;
          case "write": allowed=s.live&&idle&&(writable||fault==="let_implies_mut"&&rebindable);break;
          case "rebind": allowed=s.live&&s.id===0&&(rebindable||fault==="mut_implies_rebind"&&writable)&&(idle||fault==="rebind_with_loan");if(allowed){t.retired|=bit;t.id=1;}break;
          case "read_loan": allowed=s.live&&!s.writer&&s.readers<2;if(allowed)t.readers++;break;
          case "end_read": allowed=s.live&&s.readers>0;if(allowed)t.readers--;break;
          case "mut_loan": allowed=s.live&&idle&&writable;if(allowed)t.writer=true;break;
          case "end_mut": allowed=s.live&&s.writer;if(allowed)t.writer=false;break;
          case "move": allowed=s.live&&idle;if(allowed){t.live=false;t.moved|=bit;}break;
          case "old_read": case "old_write": allowed=!!s.moved&&fault==="stale_source";break;
          case "drop": allowed=s.live&&idle;if(allowed){t.live=false;t.retired|=bit;}break;
        }
        if(!allowed){rejects++;continue;}
        edges++;
        if(a==="write"&&!writable)throw Error("readonly write");
        if(a==="rebind"&&!rebindable)throw Error("fixed rebind");
        if(a==="rebind"&&!idle)throw Error("rebind invalidates loan");
        if(a==="old_read"||a==="old_write")throw Error("stale source access");
        if(t.writer&&t.readers)throw Error("overlapping loan");
        if(t.writer&&!writable)throw Error("readonly writer");
        if(t.retired&t.moved)throw Error("double ownership disposition");
        if(t.live&&((t.retired|t.moved)&(1<<t.id)))throw Error("live disposed object");
        if(!t.live&&(t.writer||t.readers))throw Error("loan on dead binding");
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push(t);}
      }
    }
  }
  return {states,edges,rejects};
}

test('four binding permission modes and object disposition',()=>assert.deepEqual(verifyBindingComposition(),{"states":33,"edges":65,"rejects":298}));
test('four independent semantic regressions detected',()=>{
  assert.throws(()=>verifyBindingComposition("let_implies_mut"), /readonly write/);
  assert.throws(()=>verifyBindingComposition("mut_implies_rebind"), /fixed rebind/);
  assert.throws(()=>verifyBindingComposition("rebind_with_loan"), /rebind invalidates loan/);
  assert.throws(()=>verifyBindingComposition("stale_source"), /stale source access/);
});

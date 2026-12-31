// Bounded receiver-permission reference only; not an implementation refinement proof.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyReceiverPermissions(fault=""){
  const actions=["read_loan","release_read","write_loan","release_write","enter_read","enter_mut","return","raise","read_owner","write_owner","move_owner"];
  let states=0,accepted=0,rejected=0;
  for(const fixed of [false,true])for(const writable of [false,true]){
    const start={live:true,readers:0,writer:false,call:"none"};
    const q=[start], seen=new Set([JSON.stringify(start)]);
    for(let i=0;i<q.length;i++){
      const s=q[i];states++;
      for(const a of actions){
        const t={...s};let ok=false;
        const idle=s.call==="none", unborrowed=!s.writer&&!s.readers;
        switch(a){
          case "read_loan":ok=s.live&&idle&&!s.writer&&s.readers<2;if(ok)t.readers++;break;
          case "release_read":ok=idle&&s.readers>0;if(ok)t.readers--;break;
          case "write_loan":ok=s.live&&idle&&unborrowed&&writable;if(ok)t.writer=true;break;
          case "release_write":ok=idle&&s.writer;if(ok)t.writer=false;break;
          case "enter_read":ok=s.live&&idle&&!s.writer;if(ok)t.call="read";break;
          case "enter_mut":ok=s.live&&idle&&(unborrowed||fault==="ignore_loan")&&(writable||fault==="ignore_permission");if(ok)t.call="mut";break;
          case "return":case "raise":ok=!idle;if(ok&&!(a==="raise"&&fault==="leak_exception_loan"))t.call="none";break;
          case "read_owner":ok=s.live&&s.call!=="mut"&&!s.writer;break;
          case "write_owner":ok=s.live&&writable&&unborrowed&&(idle||fault==="owner_write_during_call");break;
          case "move_owner":ok=s.live&&unborrowed&&idle;if(ok)t.live=false;break;
        }
        if(!ok){rejected++;continue;}
        accepted++;
        if(t.call==="mut"&&(!writable||t.writer||t.readers))throw Error("invalid exclusive receiver");
        if(!t.live&&(t.call!=="none"||t.writer||t.readers))throw Error("loan on moved receiver");
        if(a==="raise"&&t.call!=="none")throw Error("exception retains receiver loan");
        if(a==="write_owner"&&!idle)throw Error("owner writes during receiver call");
        if(t.writer&&t.readers)throw Error("overlapping loans");
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);}
      }
    }
  }
  return {states,accepted,rejected};
}
test('exhaust fixed/rebindable and readonly/writable receiver states',()=>assert.deepEqual(verifyReceiverPermissions(),{"states":32,"accepted":92,"rejected":260}));
test('detect four receiver permission and exceptional release mutants',()=>{
  assert.throws(()=>verifyReceiverPermissions("ignore_loan"), /invalid exclusive receiver/);
  assert.throws(()=>verifyReceiverPermissions("ignore_permission"), /invalid exclusive receiver/);
  assert.throws(()=>verifyReceiverPermissions("leak_exception_loan"), /exception retains receiver loan/);
  assert.throws(()=>verifyReceiverPermissions("owner_write_during_call"), /owner writes during receiver call/);
});

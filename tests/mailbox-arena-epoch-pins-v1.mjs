// Bounded arena epoch, mailbox slot and external pin reference.
function verify(){
 const MAX=2, LIMIT=3, init={life:0,epoch:0,next:0,slot:null,pin:null};
 // life: open=0, closing=1, retired=2, sealed=3. serials are never reused within an epoch.
 const key=JSON.stringify, assert=(x,m)=>{if(!x)throw Error(m)};
 const actions=["close","retire","reopen","reserve","pin","drain"].map(op=>({op}));
 for(let e=0;e<=MAX;e++)for(let t=0;t<LIMIT;t++)for(let p=0;p<2;p++)for(const op of ["begin","revoke","finish","unpin"])actions.push({op,e,t,p});
 // reserve uses owner 0, external pin uses owner 1; separate authority domains.
 function step(s,a,mut=""){
  const n=JSON.parse(key(s)),x=s.slot;
  const matches=v=>v&&(a.e===s.epoch||mut==="ignore-epoch")&&a.t===v.t&&a.p===v.p;
  switch(a.op){
   case "close": if(s.life!==0)return null;n.life=1;return n;
   case "retire":
    if(s.life!==1||(x&&mut!=="retire-slot")||(s.pin&&mut!=="retire-pin"))return null;
    n.life=s.epoch===MAX?3:2;return n;
   case "reopen":
    if(s.life!==2&&!(mut==="wrap-epoch"&&s.life===3))return null;
    n.life=0;n.epoch=s.epoch===MAX?0:s.epoch+1;n.next=0;return n;
   case "reserve":
   case "pin":
    if((s.life!==0&&mut!=="admit-closing")||s.next===LIMIT)return null;
    if(a.op==="reserve"){if(x)return null;n.slot={t:n.next++,p:0,phase:1,pending:false};}
    else{if(s.pin)return null;n.pin={t:n.next++,p:1};}return n;
   case "begin": if(!matches(x)||x.phase!==1)return null;n.slot.phase=2;return n;
   case "revoke":
    if(!matches(x))return null;
    if(x.phase===1)n.slot.phase=4;
    else if(x.phase===2){n.slot.pending=true;if(mut==="early-revoke")n.slot.phase=4;}
    else return null;return n;
   case "finish":
    if(!matches(x)||x.phase!==2)return null;
    n.slot.phase=x.pending?4:3;n.slot.pending=false;return n;
   case "drain":
    if(!x||![3,4].includes(x.phase))return null;n.slot=null;return n;
   case "unpin":
    if(!matches(s.pin))return null;n.pin=null;return n;
  }
  return null;
 }
 const q=[init],seen=new Set([key(init)]);let checks=0,accepted=0,retireBlocks=0,stale=0,reopens=0,rank=0;
 const mutants=Object.fromEntries(["ignore-epoch","retire-slot","retire-pin","wrap-epoch","admit-closing","early-revoke"].map(x=>[x,0]));
 for(let i=0;i<q.length;i++){
  const s=q[i];
  if(s.life===1){
   if(s.slot||s.pin){retireBlocks++;assert(!step(s,{op:"retire"}),"retirement with live pin");}
   const debt=v=>(v.slot?1+([1,2].includes(v.slot.phase)?1:0):0)+(v.pin?1:0);
   if(s.slot||s.pin){let a;if(s.pin)a={op:"unpin",e:s.epoch,...s.pin};else if(s.slot.phase===1)a={op:"revoke",e:s.epoch,...s.slot};else if(s.slot.phase===2)a={op:"finish",e:s.epoch,...s.slot};else a={op:"drain"};const n=step(s,a);assert(n&&debt(n)===debt(s)-1,"conditional rank");rank++;}
  }
  for(const a of actions){
   checks++;const n=step(s,a);
   if(a.e!==undefined&&a.e!==s.epoch){stale++;assert(!n,"stale epoch");}
   if(n){accepted++;
    assert(n.epoch>=s.epoch&&n.epoch<=MAX,"epoch monotonicity");
    assert(n.next>=0&&n.next<=LIMIT,"serial bound");
    if(n.epoch===s.epoch)assert(n.next>=s.next,"serial monotonicity");
    else{reopens++;assert(s.life===2&&n.life===0&&n.next===0&&!n.slot&&!n.pin,"reopen isolation");}
    if(n.life>=2)assert(!n.slot&&!n.pin,"retired live ownership");
    if(s.life===3)throw Error("sealed revival");
    if(s.life!==0&&n.epoch===s.epoch)assert(n.next===s.next,"admit after close");
    if(n.slot)assert(n.slot.t<n.next&&n.slot.p===0&&(!n.slot.pending||n.slot.phase===2),"slot authority");
    if(n.pin)assert(n.pin.t<n.next&&n.pin.p===1,"external pin authority");
    if(n.slot&&n.pin)assert(n.slot.t!==n.pin.t,"serial alias");
    if(s.slot?.phase===2&&a.op!=="finish")assert(n.slot?.phase===2&&n.slot.t===s.slot.t,"writer pin");
    const id=key(n);if(!seen.has(id)){seen.add(id);q.push(n);}
   }
   for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;
  }
 }
 assert(Object.values(mutants).every(x=>x>0),"negative control escaped");
 return {states:seen.size,checks,accepted,retireBlocks,stale,reopens,rank,mutants,scope:"single mailbox slot and independent external pin; 3 epochs, 3 serials; atomic abstract transitions, conditional progress only"};
}
console.log(JSON.stringify(verify()));

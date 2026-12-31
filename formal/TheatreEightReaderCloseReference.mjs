// Bounded writer acknowledgement and eight-reader closure model.
console.log(JSON.stringify((function verify(){
 const N=8, all=255;
 const init={phase:1,closed:false,issued:0,pins:0,done:false};
 const key=s=>`${s.phase}/${+s.closed}/${s.issued}/${s.pins}/${+s.done}`;
 const actions=[["close",0],["finish",0],["retire",0],...Array.from({length:N},(_,i)=>[["pin",i],["release",i]]).flat()];
 function walk(mut){
  const todo=[init],seen=new Set([key(init)]);let transitions=0,aborts=0,retirements=0,pinnedClosed=0;
  for(let k=0;k<todo.length;k++){const s=todo[k];if(s.closed&&s.pins)pinnedClosed++;
   for(const [op,i] of actions){let t={...s},ok=false,b=1<<i;
    if(!s.done){
     if(op==="close"&&!s.closed){t.closed=true;if(mut==="close-clears-writer"&&s.phase===1)t.phase=0;ok=true;}
     if(op==="finish"&&s.phase===1){t.phase=s.closed&&mut!=="publish-closed"?0:2;ok=true;if(!t.phase)aborts++;}
     if(op==="pin"&&s.phase===2&&(!s.closed||mut==="pin-closed")&&!(s.issued&b)){t.issued|=b;t.pins|=b;ok=true;}
     if(op==="release"&&s.phase===2&&(s.pins&b)){t.pins&=~b;ok=true;}
     if(op==="retire"&&s.phase!==1&&(!s.pins||mut==="retire-pinned")&&(s.closed||s.issued===all)){t.done=true;ok=true;retirements++;}
    }
    transitions++;
    if(!ok&&key(s)!==key(t))throw Error("rejection changed state");
    if(op==="close"&&ok&&s.phase===1&&t.phase!==1)throw Error("writer debt lost");
    if(op==="finish"&&ok&&s.closed&&t.phase===2)throw Error("revoked publication");
    if(op==="pin"&&ok&&s.closed)throw Error("closed pin");
    if(t.done&&t.pins)throw Error("retired live pin");
    if(t.pins&~t.issued||t.phase!==2&&t.pins)throw Error("mask invariant");
    const q=key(t);if(!seen.has(q)){seen.add(q);todo.push(t);}
   }
  }
  return {states:seen.size,transitions,aborts,retirements,pinnedClosed};
 }
 const positive=walk(null),negative={};
 for(const [m,w] of Object.entries({"close-clears-writer":"writer debt lost","publish-closed":"revoked publication","pin-closed":"closed pin","retire-pinned":"retired live pin"})){let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+" "+got);negative[m]=got;}
 for(const v of Object.values(positive))if(!v)throw Error("vacuous");
 return {readers:N,positive,negative,scope:"one epoch serialized abstract lifecycle; not C11 source refinement"};
})(),null,2));

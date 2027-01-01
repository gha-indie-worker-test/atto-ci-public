// Abstract model derived from RootTaskI64.Owner.Execute/CancelBeforeClaim and PublishDueLocked/CancelSleep/RetireLocked. Two sleep generations; not runtime execution.
function verifyTimerRetirement() {
  // Abstract lock-linearized root owner; bounded to two sleep generations.
  // Ready=0, executing=1, sleeping=2, terminal=3.
  // A dispatch claim may remain outstanding after execution leaves the carrier.
  const start={phase:0,claim:false,claimed:false,preCancel:false,gen:0,starts:0,resumes:0,ready:1,sleep:0,outcome:0,retired:0,observerCancelled:false};
  const q=[start],seen=new Set([JSON.stringify(start)]);
  let transitions=0,expiryWins=0,cancelWins=0,preCancelWins=0,observerDetaches=0,blockedClaims=0,mutations={staleExpiry:0,doubleRetire:0,observerCancelsProducer:0,ignoreClaim:0};
  function invariant(s){
    if(s.ready!==(s.phase===0?1:0)||s.sleep!==(s.phase===2?1:0))throw Error("reservation conservation");
    if(s.starts>1||s.resumes>s.gen||s.gen>2)throw Error("duplicate start or resume");
    if(s.phase===1&&!s.claim)throw Error("execution without claim");
    if((s.phase===3)!==(s.retired===1)||s.retired>1||s.outcome!==0&&s.phase!==3)throw Error("terminal/retirement mismatch");
    if(s.phase===3&&s.outcome===0)throw Error("missing outcome");
    if(s.preCancel&&s.starts!==0)throw Error("pre-cancelled producer executed");
  }
  function add(s,t,kind){
    invariant(t);
    if(s.observerCancelled!==t.observerCancelled&&kind!=="detach")throw Error("observer state changed");
    if(kind==="detach"&&Object.keys(s).some(k=>k!=="observerCancelled"&&s[k]!==t[k]))throw Error("observer cancellation altered producer");
    if(s.phase===3&&kind!=="release"&&kind!=="detach"&&JSON.stringify(s)!==JSON.stringify(t))throw Error("terminal resurrected");
    transitions++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push(t);}
  }
  function finish(s,outcome){return {...s,phase:3,ready:0,sleep:0,outcome,retired:s.retired+1};}
  function mutant(s,t,kind,label){try{invariant(t);if(kind==="detach"&&Object.keys(s).some(k=>k!=="observerCancelled"&&s[k]!==t[k]))throw Error("observer isolation");if(kind==="claim"&&s.claim)throw Error("outstanding claim");if(s.phase===3&&kind!=="release"&&kind!=="detach"&&JSON.stringify(s)!==JSON.stringify(t))throw Error("terminal resurrection");}catch{mutations[label]++;return;}throw Error("undetected mutant "+label);}
  for(let at=0;at<q.length;at++){
    const s=q[at];invariant(s);
    if(!s.observerCancelled){add(s,{...s,observerCancelled:true},"detach");observerDetaches++;if(s.phase!==3)mutant(s,{...finish(s,2),observerCancelled:true},"detach","observerCancelsProducer");}
    if(!s.claimed&&!s.preCancel)add(s,{...s,preCancel:true},"preCancel");
    if(s.phase===0){
      if(s.claim){blockedClaims++;mutant(s,{...s,phase:1,ready:0},"claim","ignoreClaim");}
      else if(s.preCancel){add(s,finish({...s,claim:true,claimed:true},2),"claim");preCancelWins++;}
      else add(s,{...s,phase:1,ready:0,claim:true,claimed:true,starts:s.claimed?s.starts:s.starts+1,resumes:s.claimed?s.resumes+1:s.resumes},"claim");
    }
    if(s.phase===1){
      add(s,finish(s,1),"complete");
      add(s,finish(s,3),"fault");
      if(s.gen<2)add(s,{...s,phase:2,gen:s.gen+1,sleep:1},"park");
    }
    if(s.phase===2){
      add(s,{...s,phase:0,sleep:0,ready:1},"expire");expiryWins++;
      add(s,finish(s,2),"cancelTimer");cancelWins++;
    }
    if(s.claim&&s.phase!==1)add(s,{...s,claim:false},"release");
    if(s.phase===3){mutant(s,{...s,retired:s.retired+1},"cancelTimer","doubleRetire");if(s.gen>0)mutant(s,{...s,phase:0,ready:1},"expire","staleExpiry");}
  }
  if(!Object.values(mutations).every(x=>x>0)||!expiryWins||!cancelWins||!preCancelWins||!blockedClaims)throw Error("coverage");
  return {states:seen.size,transitions,expiryWins,cancelWins,preCancelWins,observerDetaches,blockedClaims,mutations,scope:"bounded abstract lock-linearized scalar timer owner; not concurrent C# memory-model or liveness proof"};
}
console.log(JSON.stringify(verifyTimerRetirement()));

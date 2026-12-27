// Finite reference: two slots, three owners, epochs 0..3. No runtime refinement or liveness claim.
function checkHistories() {
  const owners=[1,2,3], cap=3;
  const empty=()=>({owner:0,epoch:0,origin:0});
  const actions=[];
  for(let slot=0;slot<2;slot++){
    for(const owner of owners)actions.push({kind:"issue",slot,owner});
    for(const owner of owners)for(let epoch=0;epoch<=cap;epoch++){
      for(const kind of ["inspect","claim","log","discard","drop","resolve","retire"])
        actions.push({kind,slot,owner,epoch,checked:true});
      actions.push({kind:"resolve",slot,owner,epoch,checked:false});
      for(const to of owners)if(to!==owner)for(const checked of [false,true])actions.push({kind:"transfer",slot,owner,epoch,to,checked});
    }
  }
  for(const owner of owners)actions.push({kind:"exit",owner});
  const modes=["normal","log_resolves","refusal_resolves","stale_authority","sibling_loss","exit_ignores_second","retire_live","epoch_reset"];
  const key=s=>JSON.stringify(s);
  const live=s=>s.owner>=1&&s.owner<=3;
  function transition(state,a,mode){
    const out=state.map(x=>({...x}));
    if(a.kind==="exit")return {ok:!(mode==="exit_ignores_second"?out.slice(0,1):out).some(x=>x.owner===a.owner),out};
    const x=out[a.slot];
    if(a.kind==="issue"){
      if(x.owner!==0||x.epoch===cap)return {ok:false,out};
      x.epoch++;x.origin=x.epoch;x.owner=a.owner;
      return {ok:true,out};
    }
    if(a.kind==="retire"){
      if((x.owner===4||mode==="retire_live"&&live(x))&&x.epoch===a.epoch){
        x.owner=0;x.origin=0;if(mode==="epoch_reset")x.epoch=0;
        return {ok:true,out};
      }
      return {ok:false,out};
    }
    if(!live(x)||x.owner!==a.owner||(mode!=="stale_authority"&&x.epoch!==a.epoch))return {ok:false,out};
    if(a.kind==="transfer"){
      if(!a.checked||x.epoch===cap){
        if(mode==="refusal_resolves")x.owner=4;
        return {ok:false,out};
      }
      x.owner=a.to;x.epoch++;
      if(mode==="sibling_loss")out[1-a.slot].owner=0;
      return {ok:true,out};
    }
    if(a.kind==="resolve"&&a.checked){x.owner=4;return {ok:true,out};}
    if(a.kind==="log"&&mode==="log_resolves")x.owner=4;
    return {ok:["inspect","claim","log"].includes(a.kind),out};
  }
  // Independent admission specification, then relational postconditions.
  function violation(s,a,r){
    if(a.kind==="exit")return r.ok!==s.every(x=>x.owner!==a.owner)||key(s)!==key(r.out);
    const x=s[a.slot], y=r.out[a.slot];
    if(key(s[1-a.slot])!==key(r.out[1-a.slot]))return true;
    const auth=live(x)&&x.owner===a.owner&&x.epoch===a.epoch;
    const rule={
      issue:x.owner===0&&x.epoch<cap,
      retire:x.owner===4&&x.epoch===a.epoch,
      transfer:auth&&a.checked&&x.epoch<cap,
      resolve:auth&&a.checked,
      inspect:auth,claim:auth,log:auth,discard:false,drop:false
    }[a.kind];
    if(r.ok!==rule)return true;
    if(!rule||["inspect","claim","log"].includes(a.kind))return key(x)!==key(y);
    if(a.kind==="issue")return y.owner!==a.owner||y.epoch!==x.epoch+1||y.origin!==y.epoch;
    if(a.kind==="retire")return y.owner!==0||y.origin!==0||y.epoch!==x.epoch;
    if(a.kind==="transfer")return y.owner!==a.to||y.epoch!==x.epoch+1||y.origin!==x.origin;
    return y.owner!==4||y.origin!==x.origin||y.epoch!==x.epoch;
  }
  const start=[empty(),empty()], states=[start],seen=new Set([key(start)]);
  const witnesses={},counts=Object.fromEntries(modes.map(m=>[m,0]));
  let transitions=0,admitted=0;
  for(let i=0;i<states.length;i++){
    const s=states[i];
    for(const a of actions){
      const normal=transition(s,a,"normal");transitions++;
      if(violation(s,a,normal))throw Error("reference violation "+JSON.stringify({s,a,normal}));
      if(normal.ok)admitted++;
      const k=key(normal.out);
      if(!seen.has(k)){seen.add(k);states.push(normal.out);}
      for(const m of modes.slice(1)){
        const result=transition(s,a,m);
        if(violation(s,a,result)){counts[m]++;if(!witnesses[m])witnesses[m]={s,a,result};}
      }
    }
  }
  for(const m of modes.slice(1))if(!counts[m])throw Error("undetected mutant "+m);
  return {states:states.length,actions:actions.length,transitions,admitted,counts,witnesses};
}
console.log(JSON.stringify(checkHistories()));

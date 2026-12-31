// Bounded abstract ownership model, not production compiler or allocator proof.
// Two slots, two arena payload identities, one exclusive abstract loan per slot.
// Pair descriptor is split into key + owner slot; only explicit payload construction allocates.
// Replacement reserves fresh payload before old destruction; failed initializer rolls back temporary.
// No user destructor effects, concurrency, cross-actor transfer, or generation-wrap claim.
function verifyOwnedPair(){
  const N=2, names=[0,1], keys=["n","other"], empty=()=>({slots:[null,null],closed:false});
  const actions=[{op:"retire"}];
  for(const s of names){
    for(const k of keys){actions.push({op:"new",s,k},{op:"replace",s,k},{op:"fail",s,k});}
    actions.push({op:"move",s,t:1-s},{op:"borrow",s},{op:"release",s},{op:"drop",s},{op:"copy",s,t:1-s});
  }
  // Abstract fresh payload identities 0 and 1, not memory addresses.
  function spec(r,a){
    const s=r.slots.map(x=>x&&({...x})), closed=r.closed, old=s[a.s];
    const no=()=>({ok:false,state:r,events:[]});
    if(closed)return no();
    const free=names.find(id=>!s.some(x=>x?.id===id));
    const yes=(events=[],done=false)=>({ok:true,state:{slots:s,closed:done},events});
    switch(a.op){
      case "new":
        if(old||free===undefined)return no();
        s[a.s]={id:free,key:a.k,loan:false};return yes(["alloc:"+free]);
      case "replace":case "fail":
        if(!old||old.loan||free===undefined)return no();
        if(a.op==="fail")return {ok:false,state:r,events:["alloc:"+free,"drop:"+free]};
        s[a.s]={id:free,key:a.k,loan:false};return yes(["alloc:"+free,"drop:"+old.id]);
      case "move":
        if(!old||old.loan||s[a.t])return no();
        s[a.t]=old;s[a.s]=null;return yes();
      case "borrow":
        if(!old||old.loan)return no();old.loan=true;return yes();
      case "release":
        if(!old?.loan)return no();old.loan=false;return yes();
      case "drop":
        if(!old||old.loan)return no();s[a.s]=null;return yes(["drop:"+old.id]);
      case "retire":
        if(s.some(x=>x?.loan))return no();
        const events=s.filter(Boolean).map(x=>"drop:"+x.id);
        s.fill(null);return yes(events,true);
      default:return no();
    }
  }
  const initial={owner:[-1,-1],key:[null,null],loans:[false,false],live:[false,false],closed:false};
  function observe(l){
    return {slots:l.owner.map((id,s)=>id===-1?null:{id,key:l.key[s],loan:l.loans[s]}),closed:l.closed};
  }
  function impl(l,a,mut=""){
    const x={owner:l.owner.slice(),key:l.key.slice(),loans:l.loans.slice(),live:l.live.slice(),closed:l.closed};
    const events=[], id=x.owner[a.s], busy=x.loans[a.s];
    const end=ok=>({ok,state:x,events});
    const no=()=>({ok:false,state:l,events:[]});
    const alloc=()=>{const j=x.live.indexOf(false);if(j!==-1){x.live[j]=true;events.push("alloc:"+j);}return j;};
    const drop=j=>{if(j<0||!x.live[j])throw Error("invalid drop");x.live[j]=false;events.push("drop:"+j);};
    const clear=s=>{x.owner[s]=-1;x.key[s]=null;x.loans[s]=false;};
    if(x.closed)return no();
    switch(a.op){
      case "new":{
        if(id!==-1)return no();
        const j=alloc();if(j<0)return no();x.owner[a.s]=j;x.key[a.s]=a.k;return end(true);}
      case "replace":case "fail":{
        if(id===-1||(busy&&mut!=="replace-loaned"))return no();
        const j=alloc();if(j<0)return no();
        if(a.op==="fail"){if(mut!=="leak-on-failure")drop(j);return end(false);}
        if(mut!=="skip-old-drop")drop(id);
        x.owner[a.s]=j;x.key[a.s]=a.k;return end(true);}
      case "move":
        if(id===-1||busy||x.owner[a.t]!==-1)return no();
        x.owner[a.t]=id;x.key[a.t]=x.key[a.s];if(mut!=="duplicate-owner")clear(a.s);return end(true);
      case "copy":
        if(mut!=="allow-copy"||id===-1||x.owner[a.t]!==-1)return no();
        x.owner[a.t]=id;x.key[a.t]=x.key[a.s];return end(true);
      case "borrow":
        if(id===-1||busy)return no();x.loans[a.s]=true;return end(true);
      case "release":
        if(!busy)return no();x.loans[a.s]=false;return end(true);
      case "drop":
        if(id===-1||busy)return no();drop(id);clear(a.s);return end(true);
      case "retire":
        if(x.loans.some(Boolean)&&mut!=="retire-loaned")return no();
        for(const s of names){if(x.owner[s]!==-1){drop(x.owner[s]);clear(s);}}
        x.closed=true;return end(true);
      default:return no();
    }
  }
  const sig=JSON.stringify, eq=(a,b)=>sig(a)===sig(b);
  function inv(l){
    return names.every(id=>l.owner.filter(i=>i===id).length===(l.live[id]?1:0))&&
      names.every(s=>l.owner[s]!==-1||(!l.loans[s]&&l.key[s]===null))&&
      (!l.closed||l.live.every(x=>!x));
  }
  function matches(r,t,l){
    if(r.ok!==t.ok||!eq(r.events,t.events)||!eq(r.state,observe(t.state))||!inv(t.state))return false;
    const live=l.live.slice();
    for(const e of t.events){
      const [op,j]=e.split(":"),i=Number(j);
      if(op==="alloc"&&live[i]||op==="drop"&&!live[i])return false;
      live[i]=op==="alloc";
    }
    return eq(live,t.state.live);
  }
  const queue=[[empty(),initial]],seen=new Set([sig(empty())]),killed=Object.fromEntries(["replace-loaned","leak-on-failure","skip-old-drop","duplicate-owner","allow-copy","retire-loaned"].map(m=>[m,0]));
  let edges=0,failedCleanup=0,denied=0;
  for(let i=0;i<queue.length;i++){
    const [r,l]=queue[i];if(!inv(l)||!eq(r,observe(l)))throw Error("bad initial refinement");
    for(const a of actions){
      const ref=spec(r,a),got=impl(l,a);
      if(!matches(ref,got,l))throw Error(sig({r,a,ref,got}));
      if(!got.ok){denied++;if(got.events.length)failedCleanup++;}
      for(const m of Object.keys(killed)){
        if(!matches(ref,impl(l,a,m),l))killed[m]++;
      }
      const key=sig(ref.state);if(!seen.has(key)){seen.add(key);queue.push([ref.state,got.state]);}
      edges++;
    }
  }
  if(Object.values(killed).some(n=>n===0))throw Error("surviving fault");
  return {states:seen.size,actions:actions.length,edges,denied,failedCleanup,killed};
}
console.log(JSON.stringify(verifyOwnedPair()));

// Independent finite two-key asynchronous watch reference. No runtime/guest proof.
// Three historical revisions, one queue slot, one active dispatch, four nonreused tickets.
function verifyInflightWatch(mutant="none"){
  // history of [key,value], cursor, cache revision per key, applied revision per key, dirty mask, queue key, in-flight [key,revision,ticket], last ticket
  const initial=[[],0,[0,0],[0,0],0,-1,null,0];
  const key=JSON.stringify, q=[initial], seen=new Set([key(initial)]), maxRevision=3,maxTicket=4;
  const assert=(x,m)=>{if(!x)throw Error(m)};
  let transitions=0,gaps=0,duplicates=0,overflow=0,late=0,stale=0,dispatches=0,completed=0,converged=0,aba=0;
  const latest=(history,upto=history.length)=>{const v=[0,0];for(let i=0;i<upto;i++)v[history[i][0]]=i+1;return v};
  const copy=s=>[s[0],s[1],s[2].slice(),s[3].slice(),s[4],s[5],s[6],s[7]];
  function snapshot(s){
    const t=copy(s);t[1]=s[0].length;t[2]=latest(s[0]);
    for(let k=0;k<2;k++)if(t[2][k]!==t[3][k])t[4]|=1<<k;
    return t;
  }
  function deliver(s,rev){
    if(rev<=0||rev>s[0].length)return s;
    if(rev<=s[1]&&mutant!=="duplicate")return s;
    if(rev>s[1]+1&&mutant!=="gap")return snapshot(s);
    const t=copy(s),k=s[0][rev-1][0];t[1]=rev;t[2][k]=rev;
    if(t[2][k]!==t[3][k])t[4]|=1<<k;
    return t;
  }
  function schedule(s,k){
    if(!(s[4]&(1<<k)))return s;
    if(s[6]?.[0]===k&&mutant!=="duplicate_inflight")return s;
    if(s[5]!==-1){
      if(mutant==="overflow"&&s[5]!==k){const t=copy(s);t[4]&=~(1<<k);return t}
      return s;
    }
    const t=copy(s);t[5]=k;return t;
  }
  function dispatch(s){
    if(s[5]===-1||s[6]||s[7]>=maxTicket)return s;
    const t=copy(s),k=s[5];t[5]=-1;t[7]++;t[6]=[k,s[2][k],t[7]];
    return t;
  }
  function finish(s,ticket){
    if(!s[6]||(s[6][2]!==ticket&&mutant!=="stale_ticket"))return s;
    const t=copy(s),[k,rev]=s[6];t[3][k]=rev;t[6]=null;
    if(rev===t[2][k]||mutant==="clear_newer")t[4]&=~(1<<k);
    return t;
  }
  const add=t=>{transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t)}};
  for(let i=0;i<q.length;i++){
    const s=q[i], [history,cursor,cache,applied,dirty,queued,p,last]=s;
    assert(key(cache)===key(latest(history,cursor)),"cursor and cached revision disagree");
    for(let k=0;k<2;k++){
      assert(applied[k]<=cache[k],"applied revision exceeds observed revision");
      if(applied[k]!==cache[k])assert(dirty&(1<<k),"newer dirty revision lost");
    }
    if(queued!==-1)assert((dirty&(1<<queued))&&p?.[0]!==queued,"duplicate or clean queued work");
    if(p)assert((dirty&(1<<p[0]))&&p[1]<=cache[p[0]]&&p[2]===last,"invalid in-flight reservation");
    if(history.length<maxRevision)for(let k=0;k<2;k++){
      const old=history.filter(x=>x[0]===k).length%2;
      const t=copy(s);t[0]=[...history,[k,1-old]];add(t);
    }
    for(let rev=0;rev<=maxRevision;rev++){
      const t=deliver(s,rev);
      if(rev>0&&rev<=cursor){duplicates++;assert(key(t)===key(s),"duplicate watch changed state");}
      if(rev>cursor+1&&rev<=history.length){gaps++;assert(t[1]===history.length&&key(t[2])===key(latest(history)),"gap skipped snapshot");}
      add(t);
    }
    add(snapshot(s));
    for(let k=0;k<2;k++){
      const t=schedule(s,k);
      if(queued!==-1&&queued!==k&&(dirty&(1<<k))&&p?.[0]!==k){overflow++;assert(t[4]===dirty,"queue overflow erased dirty work");}
      if(p?.[0]===k)assert(key(t)===key(s),"duplicate in-flight key queued");
      add(t);
    }
    const launched=dispatch(s);if(launched!==s)dispatches++;add(launched);
    for(let ticket=0;ticket<=maxTicket;ticket++){
      const t=finish(s,ticket);
      if(!p||p[2]!==ticket){stale++;assert(key(t)===key(s),"stale ticket settled current work");}
      else{
        completed++;const k=p[0];
        if(cache[k]!==p[1]){late++;assert(t[4]&(1<<k),"old completion cleared newer revision");const value=rev=>rev?history[rev-1][1]:0;if(value(cache[k])===value(p[1]))aba++;}
        else assert(!(t[4]&(1<<k)),"matching completion left dirty work");
        assert(t[3][k]===p[1]&&!t[6],"completion did not apply captured revision");
      }
      add(t);
    }
    // Constructive stable-store progress after one resnapshot, with enough ticket capacity.
    let t=snapshot(s);
    if(t[6]){
      const [k,rev,ticket]=t[6], newer=t[2][k]!==rev;t=finish(t,ticket);
      if(newer)assert(t[4]&(1<<k),"old completion cleared newer revision");
    }
    for(let j=0;j<3&&t[4]&&t[7]<maxTicket;j++){
      if(t[5]===-1)t=schedule(t,(t[4]&1)?0:1);
      t=dispatch(t);assert(t[6],"no bounded queue progress");t=finish(t,t[6][2]);
    }
    if(t[4])assert(t[7]===maxTicket,"stable achievable state failed convergence");
    else {assert(t[5]===-1&&!t[6]&&key(t[3])===key(latest(history)),"false quiescence");converged++;}
  }
  assert(gaps&&duplicates&&overflow&&late&&stale&&dispatches&&completed&&converged&&aba,"vacuous coverage");
  return {states:seen.size,transitions,gaps,duplicates,overflow,late,stale,dispatches,completed,converged,aba};
}
const result=verifyInflightWatch();
for(const [m,w] of Object.entries({"gap":"gap skipped snapshot","duplicate":"duplicate watch changed state","overflow":"queue overflow erased dirty work","duplicate_inflight":"duplicate in-flight key queued","stale_ticket":"stale ticket settled current work","clear_newer":"old completion cleared newer revision"})){let caught=false;try{verifyInflightWatch(m)}catch(e){if(e.message!==w)throw e;caught=true;console.log(m+": "+e.message)}if(!caught)throw Error("surviving mutant "+m);}
console.log(JSON.stringify(result));

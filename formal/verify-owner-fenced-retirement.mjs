// HOST_ONLY: bounded serialized contract. Genuine-token provenance and physical return are abstract trusted inputs.
function verifyFencedRetirement(){
  const check=(x,m)=>{if(!x)throw Error(m)};
  function explore(N,G,C,mutant=""){
    const initial=Array.from({length:N},()=>[1,0,0,0]); // generation, phase, live, minted mask
    const key=s=>JSON.stringify(s),states=[initial],seen=new Set([key(initial)]);
    const actions=[];
    for(let owner=0;owner<N;owner++){
      for(const op of ["admit","return","seal","issue","restart"])actions.push([op,owner,-1,0,false]);
      for(let issuer=0;issuer<N;issuer++)for(let gen=1;gen<=G;gen++)for(const genuine of [false,true])
        actions.push(["publish",owner,issuer,gen,genuine]);
    }
    let edges=0,accepted=0,denied=0,publications=0,restarts=0,stale=0,foreign=0,forged=0,unissued=0;
    function inv(s){
      for(const [g,p,l,m] of s){
        check(g>=1&&g<=G&&p>=0&&p<=3&&l>=0&&l<=C,"bounds");
        check(p<2||l===0,"retirement while live");
        const expected=((1<<(g-1))-1)+(p>=2?(1<<(g-1)):0);
        check(m===expected,"mint history");
      }
    }
    for(let k=0;k<states.length;k++){
      const s=states[k];inv(s);
      for(const [op,o,i,t,auth] of actions){
        const n=JSON.parse(key(s)),[g,p,l,m]=s[o];let ok=false;
        const minted=op==="publish"&&Boolean(s[i][3]&(1<<(t-1)));
        if(op==="admit"&&p===0&&l<C){n[o][2]++;ok=true;}
        if(op==="return"&&p<2&&l>0){n[o][2]--;ok=true;}
        if(op==="seal"&&p===0){n[o][1]=1;ok=true;}
        if(op==="issue"&&p===1&&(l===0||mutant==="early-issue")){n[o][1]=2;n[o][3]|=1<<(g-1);ok=true;}
        if(op==="publish"&&(p===2||(mutant==="double-publish"&&p===3))&&
            (auth||mutant==="forge")&&(minted||mutant==="unissued")&&
            (o===i||mutant==="ignore-owner")&&(g===t||mutant==="ignore-generation")){
          n[o][1]=3;ok=true;
        }
        if(op==="restart"&&(p===3||(mutant==="premature-restart"&&p===2))&&g<G){n[o][0]++;n[o][1]=0;ok=true;}
        // Separate pre-state contract: validate every allowed operation, including no-op acceptance.
        const allowed={
          admit:p===0&&l<C,return:p<2&&l>0,seal:p===0,
          issue:p===1&&l===0,restart:p===3&&g<G,
          publish:p===2&&auth&&minted&&i===o&&t===g
        }[op];
        check(ok===allowed,"contract mismatch: "+op);
        inv(n);edges++;
        if(ok){accepted++;if(op==="publish")publications++;if(op==="restart")restarts++;}
        else{
          denied++;check(key(n)===key(s),"denial changed state");
          if(op==="publish"&&p===2){
            if(!auth)forged++;
            else if(!minted)unissued++;
            else if(i!==o)foreign++;
            else if(t!==g)stale++;
          }
        }
        for(let j=0;j<N;j++)if(j!==o)check(key(n[j])===key(s[j]),"cross-owner mutation");
        const h=key(n);if(!seen.has(h)){seen.add(h);states.push(n);}
      }
    }
    return {N,G,C,states:seen.size,edges,accepted,denied,publications,restarts,stale,foreign,forged,unissued};
  }
  const profiles=[[1,2,1],[2,2,1],[2,2,2],[2,3,2]].map(v=>explore(...v));
  const controls={};
  for(const m of ["early-issue","double-publish","forge","ignore-owner","ignore-generation","premature-restart"]){
    try{explore(2,2,2,m);controls[m]="ESCAPED";}catch(e){controls[m]=e.message;}
    check(controls[m]!=="ESCAPED","undetected "+m);
  }
  // The unissued-token guard is redundant for same owner/generation at phase=2:
  // issuance history is implied by the phase invariant; do not claim a killed mutant.
  return {profiles,controls};
}
const result=verifyFencedRetirement();
const expected={"profiles":[{"N":1,"G":2,"C":1,"states":12,"edges":108,"accepted":15,"denied":93,"publications":2,"restarts":1,"stale":1,"foreign":0,"forged":4,"unissued":1},{"N":2,"G":2,"C":1,"states":144,"edges":3744,"accepted":360,"denied":3384,"publications":48,"restarts":24,"stale":24,"foreign":40,"forged":192,"unissued":80},{"N":2,"G":2,"C":2,"states":256,"edges":6656,"accepted":736,"denied":5920,"publications":64,"restarts":32,"stale":32,"foreign":48,"forged":256,"unissued":112},{"N":2,"G":3,"C":2,"states":576,"edges":19584,"accepted":1680,"denied":17904,"publications":144,"restarts":96,"stale":144,"foreign":180,"forged":864,"unissued":396}],"controls":{"early-issue":"contract mismatch: issue","double-publish":"contract mismatch: publish","forge":"contract mismatch: publish","ignore-owner":"contract mismatch: publish","ignore-generation":"contract mismatch: publish","premature-restart":"contract mismatch: restart"}};
if(JSON.stringify(result)!==JSON.stringify(expected)) throw Error('retirement receipt drift');
console.log(JSON.stringify(result));

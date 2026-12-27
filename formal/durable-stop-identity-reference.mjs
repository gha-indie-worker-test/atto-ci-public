// Bounded abstract model: two receipt IDs, two generations, one shutdown per generation.
// Atomic steps and a trusted persistent commit are assumed. A simulated crash loses only
// the volatile hibernation receipt before retirement. No physical crash or runtime proof.
function verify(mode) {
  const init={g:1,high:1,p:"running",a:0,s:0,c:0,e1:0,e2:0,f:-1,d:0,r:0,ret:false,crash:false};
  const q=[{s:init,t:[]}],seen=new Set([JSON.stringify(init)]);
  const witness={duplicate:false,unadmitted:false,stale:false,recover:false,rollover:false,exhaustion:false};
  let edges=0,violation=null;
  const pop=n=>(n&1)+((n>>1)&1);
  function invalid(s){
    if(s.g!==s.high||s.g<1||s.g>2)return "generation_reuse";
    if((s.s&s.a)!==s.s)return "unadmitted_settlement";
    if(s.c!==pop(s.s))return "duplicate_settlement";
    if(s.e1!==((s.s&1)?s.g:0)||s.e2!==((s.s&2)?s.g:0))return "stale_settlement";
    if(s.f!==-1&&s.f!==s.a)return "late_admission";
    if(["hibernating","retiring","retired","stopped"].includes(s.p)&&s.s!==s.a)return "undrained";
    if(s.d!==0&&s.d!==s.g)return "foreign_commit";
    if(s.r!==0&&(s.r!==s.g||s.r!==s.d))return "invalid_receipt";
    if(s.ret&&(s.d!==s.g||s.r!==s.g))return "premature_retirement";
    if(s.p==="stopped"&&(!s.ret||s.d!==s.g||s.r!==s.g||s.f!==s.a||s.s!==s.a))return "false_success";
    return null;
  }
  for(let i=0;i<q.length;i++){
    const {s,t}=q[i],bad=invalid(s);
    if(bad){violation={bad,trace:t,state:s};break;}
    function step(label,delta={}){
      edges++;const n={...s,...delta},key=JSON.stringify(n);
      if(!seen.has(key)){seen.add(key);q.push({s:n,t:[...t,label]});}
    }
    if(s.p==="running"){
      for(const id of [1,2])if(!(s.a&id))step("admit "+id,{a:s.a|id});
      step("freeze",{p:"draining",f:s.a});
    }
    if(["running","draining"].includes(s.p)){
      for(const id of [1,2])for(const epoch of [s.g,...(s.g>1?[s.g-1]:[])]){
        const settled={s:s.s|id,c:s.c+1,[id===1?"e1":"e2"]:epoch};
        if(epoch!==s.g){
          if((s.a&id)&&!(s.s&id))witness.stale=true;
          step("stale settle "+id,mode==="stale_settle"&&(s.a&id)&&!(s.s&id)?settled:{});
        }else if(!(s.a&id)){
          witness.unadmitted=true;step("unadmitted settle "+id,mode==="unadmitted"?settled:{});
        }else if(s.s&id){
          witness.duplicate=true;step("duplicate settle "+id,mode==="duplicate"?{c:s.c+1}:{});
        }else step("settle "+id,settled);
      }
    }
    if(s.p==="draining"&&s.a===s.s)step("begin hibernate",{p:"hibernating"});
    if(s.p==="hibernating"){
      if(!s.d)step("durable commit",{d:s.g});
      if(s.d===s.g)step("observe durable receipt",{r:s.g,p:"retiring"});
      if(s.g>1)step("old hibernation receipt",mode==="stale_receipt"?{r:s.g-1,p:"retiring"}:{});
      if(mode==="phantom_commit"&&!s.d)step("observe uncommitted receipt",{r:s.g,p:"retiring"});
    }
    if(s.p==="retiring"){
      if(!s.crash)step("lose volatile receipt before retirement",{r:0,p:"hibernating",crash:true});
      step("retire resources",{ret:true,p:"retired"});
    }
    if(s.p==="retired")step("publish STOP",{p:"stopped"});
    if(s.p==="stopped"){
      if(s.crash)witness.recover=true;
      if(s.g<2){
        witness.rollover=true;step("next generation",{...init,g:s.g+1,high:s.g+1});
      }else{
        witness.exhaustion=true;step("generation exhausted",mode==="wrap"?{...init,high:s.high}:{});
      }
    }
  }
  return {mode,states:seen.size,edges,witness,violation};
}
const cases={"safe":null,"duplicate":"duplicate_settlement","unadmitted":"unadmitted_settlement","stale_settle":"stale_settlement","stale_receipt":"invalid_receipt","phantom_commit":"invalid_receipt","wrap":"generation_reuse"};
(function run(verify,cases){const out=[];for(const [m,e] of Object.entries(cases)){const r=verify(m);if((r.violation?.bad??null)!==e)throw Error(JSON.stringify(r));if(m==="safe"&&!Object.values(r.witness).every(Boolean))throw Error("missing witness");out.push(r);console.log(JSON.stringify(r));}console.log("DURABLE_STOP_IDENTITY_PASS");return out;})(verify,cases);

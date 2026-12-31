// Bounded reference model only; not compiler or runtime certification.
function verifyLocalLoans() {
  // Bounded, sequential, lexical model. One object, three binding slots.
  const N=3, start={owner:0,loans:[-1,-1,-1],alive:true};
  const key=s=>JSON.stringify(s);
  const valid=(s)=> {
    if(!s.alive)return s.owner===-1&&s.loans.every(x=>x===-1);
    if(s.owner<0||s.owner>=N||s.loans[s.owner]!==-1)return false;
    for(let i=0;i<N;i++) {
      if(s.loans[i]===-1)continue;
      let j=i,seen=new Set();
      while(j!==s.owner) {
        if(j<0||j>=N||seen.has(j))return false;
        seen.add(j);j=s.loans[j];
      }
    }
    return true;
  };
  const live=(s,i)=>s.alive&&(i===s.owner||s.loans[i]!==-1);
  const empty=(s,i)=>!live(s,i);
  const hasLoans=s=>s.loans.some(x=>x!==-1);
  const actions=[];
  for(let i=0;i<N;i++){
    actions.push(["read",i],["write",i],["drop",i],["release",i],["escape",i],["upgrade",i]);
    for(let j=0;j<N;j++)actions.push(["borrow",i,j],["move",i,j]);
  }
  function next(s,[op,i,j],mutant="") {
    if(!live(s,i))return null;
    const owner=i===s.owner, n={...s,loans:[...s.loans]};
    switch(op){
      case "read":return n;
      case "write":return owner&&(!hasLoans(s)||mutant==="write-with-loan")?n:null;
      case "upgrade":return mutant==="upgrade-loan"&&!owner?n:null;
      case "escape":return (owner&&!hasLoans(s)||mutant==="escape-loan"&&!owner||mutant==="escape-owner-with-loan"&&owner)?n:null;
      case "borrow":
        if(!empty(s,j))return null;
        n.loans[j]=mutant==="wrong-root"?j:i;return n;
      case "move":
        if(!empty(s,j)||(!owner&&mutant!=="move-loan")||(hasLoans(s)&&mutant!=="move-with-loan"&&mutant!=="move-loan"))return null;
        n.owner=j;return n;
      case "drop":
        if(!owner||hasLoans(s))return null;
        n.owner=-1;n.alive=false;return n;
      case "release":
        if(owner||s.loans.includes(i)&&mutant!=="release-parent")return null;
        n.loans[i]=-1;return n;
      default:throw Error(op);
    }
  }
  function oracle(s,[op,i,j]){
    if(!live(s,i))return false;
    const unique=i===s.owner;
    switch(op){
      case "read":return true;
      case "borrow":return empty(s,j);
      case "write":case "drop":return unique&&!hasLoans(s);
      case "escape":return unique&&!hasLoans(s);
      case "upgrade":return false;
      case "move":return unique&&!hasLoans(s)&&empty(s,j);
      case "release":return !unique&&!s.loans.includes(i);
    }
    throw Error(op);
  }
  const q=[start],seen=new Set([key(start)]);let transitions=0,allowed=0,denied=0;
  for(let k=0;k<q.length;k++)for(const a of actions){
    const s=q[k],n=next(s,a);transitions++;
    if(Boolean(n)!==oracle(s,a))throw Error("admission mismatch");
    if(n){allowed++;if(!valid(n))throw Error("invariant violation");const id=key(n);if(!seen.has(id)){seen.add(id);q.push(n);}}
    else denied++;
  }
  const mutants=["write-with-loan","upgrade-loan","escape-loan","escape-owner-with-loan","wrong-root","move-loan","move-with-loan","release-parent"];
  const killed=mutants.filter(m=>q.some(s=>actions.some(a=>{const n=next(s,a,m);return Boolean(n)!==oracle(s,a)||n&&!valid(n);})));
  if(killed.length!==mutants.length)throw Error("undetected mutation");
  return {states:q.length,transitions,allowed,denied,mutants_detected:killed.length};
}
console.log(JSON.stringify(verifyLocalLoans()));

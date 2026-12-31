// Bounded atomic reference: generation and policy epoch 0..2, two request nonces per context.
// One actor and one permanently revocable capability. All candidate tickets have abstract verified evidence;
// no concurrent interleaving within an admission step, persistence, regrant, transport, cryptographic or liveness claim.
// Used-ticket history is never cleared in the model. Rejected attempts are stuttering transitions.
// Run node models/pqc-actor-admission-lifecycle-v1.mjs
function explore() {
  // Bounded sequential abstraction of an atomic actor admission boundary.
  const max=2, nonces=2;
  const key=s=>[s.g,s.p,+s.revoked,s.used].join(":");
  const start={g:0,p:0,revoked:false,used:0};
  const pending=[start], seen=new Set([key(start)]);
  const add=s=>{const k=key(s);if(!seen.has(k)){seen.add(k);pending.push(s);}};
  const guards=["generation","epoch","revocation","replay","receive"];
  const index=(g,p,n)=>((g*(max+1)+p)*nonces+n);
  const valid=(s,t,omit=null)=>{
    if(omit!=="generation"&&s.g!==t.g)return false;
    if(omit!=="epoch"&&s.p!==t.p)return false;
    if(omit!=="revocation"&&s.revoked)return false;
    if(omit!=="replay"&&(s.used&(1<<index(t.g,t.p,t.n)))!==0)return false;
    if(omit!=="receive"&&!t.receive)return false;
    return true;
  };
  let edges=0, attempts=0, accepted=0, rejected=0;
  const controls=Object.fromEntries(guards.map(k=>[k,0]));
  for(let i=0;i<pending.length;i++){
    const s=pending[i];
    for(const next of [s.g<max?{...s,g:s.g+1}:null,s.p<max?{...s,p:s.p+1}:null,!s.revoked?{...s,revoked:true}:null]){
      if(next){edges++;add(next);}
    }
    for(let g=0;g<=max;g++)for(let p=0;p<=max;p++)for(let n=0;n<nonces;n++)for(const receive of [false,true]){
      const t={g,p,n,receive};
      const bit=1<<index(g,p,n);
      // Independent declarative acceptance check: exact context, alive capability, unused request, receive ingress.
      const expected=receive&&g===s.g&&p===s.p&&!s.revoked&&!(s.used&bit);
      const actual=valid(s,t);
      if(actual!==expected)throw Error("admission mismatch");
      attempts++;edges++;
      if(actual){accepted++;const next={...s,used:s.used|bit};if(next.used===s.used)throw Error("no new admission");add(next);}
      else {rejected++;for(const guard of guards)if(valid(s,t,guard))controls[guard]++;}
    }
  }
  if(!Object.values(controls).every(n=>n>0)||attempts!==seen.size*36||accepted+rejected!==attempts)throw Error("incomplete coverage");
  return {states:seen.size,edges,attempts,accepted,rejected,mutationsKilled:guards.length,controls};
}
console.log(JSON.stringify(explore()));

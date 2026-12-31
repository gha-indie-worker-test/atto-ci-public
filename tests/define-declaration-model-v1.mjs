import {readFileSync} from 'node:fs';
const registry=JSON.parse(readFileSync(new URL('../contracts/define-declaration-kinds-v1.json',import.meta.url),'utf8'));
function verify(registry) {
 const must=(x,msg)=>{if(!x)throw Error(msg)};
 const expected="actor brand capability class dimension enum fnc interface macro map marker module namespace protocol record singleton struct supervisor trait tuple type unit".split(" ");
 const validate=r=>{
  must(r.contract==="atto.define-declaration-kinds"&&r.version===1&&r.evidence==="NOT_EXECUTED"&&r.introducer==="define","header");
  must(r.kinds.length===22&&r.kinds.map(x=>x.kind).sort().join(" ")===expected.join(" "),"kinds");
  must(r.kinds.every(x=>x.backend_evidence==="NOT_EXECUTED"&&x.lexical_policy==="contextual_or_existing"),"evidence/lexical");
  must(r.kinds.filter(x=>x.identity==="transparent_alias").map(x=>x.kind).sort().join(" ")==="map record tuple type","aliases");
  must(r.kinds.filter(x=>x.status==="requested").map(x=>x.kind).sort().join(" ")==="dimension protocol unit","requested");
  must(r.excluded.every(x=>!expected.includes(x))&&["const","val","let","mtd","constructor","new","make"].every(x=>r.excluded.includes(x)),"excluded");
 };
 validate(registry);
 const registryMutants=[
 r=>r.kinds.push(r.kinds[0]),
 r=>r.kinds=r.kinds.filter(x=>x.kind!=="unit"),
 r=>r.kinds.find(x=>x.kind==="protocol").backend_evidence="PASS",
 r=>r.kinds.find(x=>x.kind==="map").identity="nominal",
 r=>r.kinds.find(x=>x.kind==="dimension").lexical_policy="globally_reserved"
 ];
 for(const mutate of registryMutants){const r=JSON.parse(JSON.stringify(registry));mutate(r);let killed=false;try{validate(r)}catch{ killed=true }must(killed,"registry mutant survived")}
 // Finite model: dimension basis IDs are resolved identities, not unqualified strings.
 const basis=["pkg.physics.Length","pkg.physics.Time","pkg.physics.Mass"];
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function canonical(xs) { const m=new Map();for(const [k,e] of xs){must(Number.isSafeInteger(e),"nonintegral exponent");m.set(k,(m.get(k)||0)+e)}return [...m].filter(([,v])=>v!==0).sort(([a],[b])=>a<b?-1:a>b?1:0)}
 const vector=(a,b,c)=>[a,b,c];const dim=v=>canonical(v.map((e,i)=>[basis[i],e]));
 const mul=(a,b)=>canonical([...a,...b]);const div=(a,b)=>mul(a,b.map(([k,v])=>[k,-v]));
 const vectors=[];for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)for(let c=-2;c<=2;c++)vectors.push(vector(a,b,c));
 let pairs=0;for(const a of vectors)for(const b of vectors){const x=dim(a),y=dim(b);must(same(mul(x,y),dim(a.map((e,i)=>e+b[i]))),"multiplication");must(same(div(x,y),dim(a.map((e,i)=>e-b[i]))),"division");must(same(mul(x,y),mul(y,x)),"commutativity");must(same(div(mul(x,y),y),x),"cancellation");must(same(x,y)===a.every((e,i)=>e===b[i]),"addition dimension admission");pairs++}
 const small=vectors.filter(v=>v.every(x=>Math.abs(x)<=1));let triples=0;
 for(const a of small)for(const b of small)for(const c of small){const x=dim(a),y=dim(b),z=dim(c);must(same(mul(mul(x,y),z),mul(x,mul(y,z))),"associativity");triples++}
 must(!same(canonical([["a.Length",1]]),canonical([["b.Length",1]])),"qualified dimensions");
 const gcd=(a,b)=>b===0n?(a<0n?-a:a):gcd(b,a%b);
 function rational(n,d){must(d!==0n,"zero denominator");if(d<0n){n=-n;d=-d}const g=gcd(n,d);return[n/g,d/g]}
 const times=(a,b)=>rational(a[0]*b[0],a[1]*b[1]);const quotient=(a,b)=>rational(a[0]*b[1],a[1]*b[0]);
 const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1];
 const scales=[];for(let n=1n;n<=5n;n++)for(let d=1n;d<=5n;d++)scales.push(rational(n,d));
 let conversions=0;for(const a of scales)for(const b of scales)for(const c of scales){must(eq(times(quotient(a,b),quotient(b,c)),quotient(a,c)),"conversion composition");must(eq(times(quotient(a,b),quotient(b,a)),[1n,1n]),"round trip");conversions++}
 must(eq(times([36n,1n],quotient([1000n,1n],[3600n,1n])),[10n,1n]),"36 km/h");
 // Protocol reference: distinct sender/receiver/message labels, one terminal.
 const events=[["Client","Server","Request"],["Server","Client","Response"],["Server","Client","Failure"],["Server","Client","Request"],["Client","Server","Response"],["Client","Client","Request"],["Server","Client","Unknown"]];
 const transitions=new Map([["AwaitRequest|Client|Server|Request","AwaitReply"],["AwaitReply|Server|Client|Response","Finished"],["AwaitReply|Server|Client|Failure","Finished"]]);
 function step(s,e,defect=""){let key=[s,...e].join("|");if(defect==="wrong-role"&&s==="AwaitRequest"&&e[2]==="Request")return"AwaitReply";if(defect==="terminal-reuse"&&s==="Finished"&&e[2]==="Request")return"AwaitReply";if(defect==="skip-request"&&s==="AwaitRequest"&&e[2]==="Response")return"Finished";return transitions.get(key)??null}
 let traces=0,accepted=0,rejections=0;
 function enumerate(prefix,depth,s,valid,defect=""){if(depth===0)return;for(let i=0;i<events.length;i++){const next=step(s,events[i],defect);const p=[...prefix,i];const expected=valid&&((p.length===1&&i===0)||(p.length===2&&p[0]===0&&(i===1||i===2)));const actual=valid&&next!==null;must(actual===expected,"protocol prefix mismatch");traces++;if(actual)accepted++;else rejections++;enumerate(p,depth-1,next??s,actual,defect)}}
 enumerate([],5,"AwaitRequest",true);
 const baseCounts={traces,accepted,rejections};
 let protocolMutants=0;for(const defect of ["wrong-role","terminal-reuse","skip-request"]){let killed=false;try{enumerate([],3,"AwaitRequest",true,defect)}catch{killed=true}must(killed,"protocol mutant survived");protocolMutants++}
 return {registryKinds:22,registryMutants:5,dimensionPairs:pairs,dimensionAssertions:pairs*5,dimensionTriples:triples,scaleTriples:conversions,scaleAssertions:conversions*2,protocol:baseCounts,protocolMutants};
}
console.log(JSON.stringify(verify(registry)));

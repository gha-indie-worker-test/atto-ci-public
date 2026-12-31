// Finite refinement of fixed three-/five-voter compact snapshot admission.
// Checks exact reachable logical settlement state versus decoder predicate.
// Rejection counter abstracted away; fixed roster, no cryptographic claim.
import assert from 'node:assert/strict';
const key=s=>s.join(',');
const initial=[0,0,0,0];
const q=[initial],seen=new Set([key(initial)]);
let edges=0;
for(let i=0;i<q.length;i++){
 const [p,d,a,o]=q[i],next=[];
 if(d===0){for(const bit of [1,2,4])next.push([p|bit,d,a,o]);next.push([p,2,a,o]);if(p===7)next.push([p,1,a,o])}
 if(d===1){for(const bit of [1,2,4])next.push([p,d,a|bit,o]);if(a===7)next.push([p,d,a,1])}
 for(const s of next){edges++;if(!seen.has(key(s))){seen.add(key(s));q.push(s)}}
}
function admit(n,metadata,version,bound,p,d,a,o,mode){
 if(n!==3&&n!==5)return false;
 if(mode!=='cross_roster'&&metadata!==n)return false;
 if(!((metadata===3&&version===4&&bound===3)||(metadata===5&&version===2&&bound===0)))return false;
 if(p>7||a>7||d>2||o>1||(a&~p)!==0)return false;
 if(mode!=='incomplete_commit'&&d===1&&p!==7)return false;
 if(d!==1&&(a!==0||o!==0))return false;
 return mode==='early_outbox'||o===0||a===7;
}
let checks=0,accepted=0;const defects={};
for(const n of [3,5])for(const metadata of [3,5])for(const version of [1,2,3,4,5])for(const bound of [0,3,5])for(let p=0;p<9;p++)for(let d=0;d<4;d++)for(let a=0;a<9;a++)for(let o=0;o<2;o++){
 const want=n===metadata&&((n===3&&version===4&&bound===3)||(n===5&&version===2&&bound===0))&&seen.has(key([p,d,a,o]));
 const args=[n,metadata,version,bound,p,d,a,o];assert.equal(admit(...args,'correct'),want);checks++;if(want)accepted++;
 for(const m of ['cross_roster','incomplete_commit','early_outbox'])if(!defects[m]&&admit(...args,m)!==want)defects[m]={args,want};
}
assert.equal(Object.keys(defects).length,3);assert.equal(accepted,2*q.length);
console.log(JSON.stringify({reachable:q.length,edges,checks,accepted,defects},null,2));
console.log('THEATRE_COMPACT_ADMISSION_PASS mutants=3 guest_atto=0');

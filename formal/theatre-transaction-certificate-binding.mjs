// Factorized finite admission model: authentication/durability are trusted abstract facts, not wire fields.
// Independent voting membership and participant preparation; not a consensus or transport implementation.
function exercise(n,p,mutation="none"){
 const plan="P",ballot=2,phase="accept",value="commit";
 const roster=Array.from({length:n},(_,i)=>i+1);
 const expected=Array.from({length:p},(_,i)=>({id:i+1,epoch:i+1,intent:i+11,plan}));
 function admit(votes,receipts,outcome=value){
   if(votes.length>n)return false;
   const seen=new Set();
   for(const v of votes){
     if(!v.auth||(!roster.includes(v.id)&&mutation!=="allow_outsider")||
        (seen.has(v.id)&&mutation!=="duplicate_voter")||
        (v.plan!==plan&&mutation!=="wrong_plan")||
        (v.ballot!==ballot&&mutation!=="mixed_ballot")||
        (v.phase!==phase&&mutation!=="wrong_phase")||v.value!==outcome)return false;
     seen.add(v.id);
   }
   if((mutation==="duplicate_voter"?votes.length:seen.size)<=Math.floor(n/2))return false;
   if(outcome==="abort")return true;
   if(mutation==="majority_prepares")return receipts.length>Math.floor(p/2);
   if(receipts.length!==p)return false;
   const rseen=new Set();
   for(const r of receipts){
     const e=expected[r.id-1];
     if(!e||rseen.has(r.id)||r.epoch!==e.epoch||r.intent!==e.intent||
        (r.plan!==plan&&mutation!=="foreign_prepare")||!r.durable)return false;
     rseen.add(r.id);
   }
   return true;
 }
 const good=id=>({id,plan,ballot,phase,value,auth:true});
 const receipts=expected.map(x=>({...x,durable:true}));
 let checked=0,accepted=0;
 function test(v,r,want,label,outcome=value){
   checked++;let got=admit(v,r,outcome);if(got)accepted++;
   if(got!==want)return {n,p,mutation,label,expected:want,actual:got};
 }
 for(let vm=0;vm<1<<n;vm++)for(let pm=0;pm<1<<p;pm++){
   const v=roster.filter((_,i)=>vm&(1<<i)).map(good);
   const r=receipts.filter((_,i)=>pm&(1<<i));
   const bad=test(v,r,v.length*2>n&&r.length===p,`masks ${vm}/${pm}`);if(bad)return bad;
 }
 const quorum=roster.slice(0,Math.floor(n/2)+1).map(good);
 for(let code=0;code<6**n;code++){
   let x=code;const votes=[];let pristine=true;
   for(const id of roster){let t=x%6;x=Math.floor(x/6);if(!t)continue;
     const v=good(id);if(t===2)v.plan="Q";if(t===3)v.ballot=1;if(t===4)v.phase="prepare";if(t===5)v.auth=false;
     pristine&&=t===1;votes.push(v);
   }
   const bad=test(votes,receipts,pristine&&votes.length*2>n,`vote vector ${code}`);if(bad)return bad;
 }
 for(let code=0;code<6**p;code++){
   let x=code;const r=[];let pristine=true;
   for(const e of receipts){let t=x%6;x=Math.floor(x/6);if(!t){pristine=false;continue}
     const a={...e};if(t===2)a.plan="Q";if(t===3)a.epoch=0;if(t===4)a.intent=0;if(t===5)a.durable=false;
     pristine&&=t===1;r.push(a);
   }
   const bad=test(quorum,r,pristine,`prepare vector ${code}`);if(bad)return bad;
 }
 for(const [v,label] of [[quorum.map(()=>good(1)),"duplicate voter"],[[...quorum.slice(0,-1),good(n+1)],"outsider"]]){
   const bad=test(v,receipts,false,label);if(bad)return bad;
 }
 let bad=test(quorum,[...receipts.slice(0,-1),receipts[0]],false,"duplicate participant");if(bad)return bad;
 bad=test(quorum.map(v=>({...v,value:"abort"})),[],true,"abort without prepares","abort");if(bad)return bad;
 bad=test(quorum,[] ,false,"commit vote not abort certificate","abort");if(bad)return bad;
 return {n,p,mutation,checked,accepted};
}
const mutations=["allow_outsider","duplicate_voter","wrong_plan","mixed_ballot","wrong_phase","majority_prepares","foreign_prepare"];
const results=[exercise(3,3),exercise(3,5),exercise(5,3),exercise(5,5),...mutations.map(m=>exercise(3,3,m))];
if(results.slice(0,4).reduce((a,b)=>a+b.checked,0)!==33588||results.slice(4).some(x=>x.actual!==true||x.expected!==false))throw Error('unexpected bounded model results');
console.log(JSON.stringify(results,null,2));

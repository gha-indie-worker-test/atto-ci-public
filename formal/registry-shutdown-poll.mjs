// Two slots, one queue debt and one external debt per slot. Abstract serialized poll; no fairness assumption.
const verify = function verify(){
 function explore(mut){
 const queue=[],seen=new Set();function push(s){let k=JSON.stringify(s);if(!seen.has(k)){seen.add(k);queue.push(s)}}
 for(let a=0;a<4;a++)for(let b=0;b<4;b++)push({closed:false,t:[{q:a&1,e:(a>>1)&1},{q:b&1,e:(b>>1)&1}]});
 const poll=s=>({closed:mut!=="reopen-admission",t:s.t.map(t=>{if(!t)return null;const keep=(mut!=="ignore-queue"&&t.q)||(mut!=="ignore-external"&&t.e);return keep?(mut==="erase-debt-on-poll"?{q:0,e:0}:{...t}):null})});
 const rank=x=>x.t.reduce((a,t)=>a+(t?1+t.q+t.e:0),0);let edges=0,polls=0,retired=0,blocked=0,complete=0;
 for(let j=0;j<queue.length;j++){let s=queue[j],n=poll(s);
 let error=!n.closed?"admission-open":n.t.some((t,i)=>t===null&&s.t[i]&&(s.t[i].q||s.t[i].e))?"early-retirement":n.t.some((t,i)=>t&&(t.q!==s.t[i].q||t.e!==s.t[i].e))?"invented-settlement":rank(n)>rank(s)?"rank-increase":JSON.stringify(poll(n))!==JSON.stringify(n)?"non-idempotent":null;
 if(error)return {mut,violation:error,state:s,next:n};
 polls++;edges++;retired+=s.t.filter((t,i)=>t&&!n.t[i]).length;blocked+=n.t.filter(Boolean).length;if(n.t.every(t=>!t))complete++;push(n);
 for(let i=0;i<2;i++)for(let k of ["q","e"]){if(s.t[i]?.[k]){let x=JSON.parse(JSON.stringify(s));x.t[i][k]=0;edges++;push(x)}}
 }
 return {mut,states:queue.length,edges,polls,retired,blocked,complete};
 }
 let baseline=explore("none");if(baseline.violation||!baseline.complete||!baseline.blocked)throw Error("baseline");
 let expected={"ignore-external":"early-retirement","ignore-queue":"early-retirement","reopen-admission":"admission-open","erase-debt-on-poll":"invented-settlement"};
 let controls=Object.entries(expected).map(([m,v])=>{let x=explore(m);if(x.violation!==v)throw Error(JSON.stringify(x));return x});
 return {baseline,controls};
};
console.log(JSON.stringify(verify()));

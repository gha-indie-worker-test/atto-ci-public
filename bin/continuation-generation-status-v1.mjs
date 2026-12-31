// Bounded atomic reference model, not native refinement.
function verifyAdvance(){
 const init={g:1,closed:false,pending:0,running:0,admitted:0,returned:0};
 const events=[["admit"],["claim"],["cancel"],["finish"],["close"],... [0,1,2,3,4].map(g=>["advance",g])];
 const key=JSON.stringify,assert=(b,m)=>{if(!b)throw Error(m);};
 function step(s,[e,g]){const n={...s};let status="no_change";
 if(e==="admit"&&!s.closed&&s.pending+s.running<2&&s.admitted<4){n.pending++;n.admitted++;status="accepted";}
 if(e==="claim"&&!s.closed&&s.pending){n.pending--;n.running++;status="claimed";}
 if(e==="cancel"&&s.pending){n.pending--;n.returned++;status="cancelled";}
 if(e==="finish"&&s.running){n.running--;n.returned++;status="finished";}
 if(e==="close"&&!s.closed){n.closed=true;n.returned+=s.pending;n.pending=0;status="closed";}
 if(e==="advance"){status=s.closed?"closed":g!==s.g?"stale_generation":s.running?"execution_retained":s.g===3?"generation_exhausted":"advanced";if(status==="advanced"){n.g++;n.returned+=s.pending;n.pending=0;}}
 return {n,status};}
 function check(s,[e,g],{n,status}){
 assert(n.g>=1&&n.g<=3&&n.g>=s.g,"generation bounds");
 assert(n.pending>=0&&n.running>=0&&n.pending+n.running<=2,"capacity");
 assert(n.admitted===n.pending+n.running+n.returned,"conservation");
 if(s.closed)assert(n.closed&&n.admitted===s.admitted&&n.pending===0,"closure");
 if(e==="advance"){const expected=s.closed?"closed":g!==s.g?"stale_generation":s.running?"execution_retained":s.g===3?"generation_exhausted":"advanced";assert(status===expected,"status precedence");
 if(status==="advanced")assert(n.g===s.g+1&&n.pending===0&&n.running===0&&n.returned===s.returned+s.pending&&n.admitted===s.admitted&&n.closed===s.closed,"advancement effects");
 else assert(key(s)===key(n),"denial changed state");}
 else assert(n.g===s.g,"unrequested generation change");
 if(e!=="finish")assert(n.running>=s.running,"execution lost");
 }
 const q=[init],seen=new Set([key(init)]);let transitions=0;const statuses={};
 for(let i=0;i<q.length;i++)for(const e of events){const s=q[i],v=step(s,e);check(s,e,v);transitions++;if(e[0]==="advance")statuses[v.status]=(statuses[v.status]||0)+1;const k=key(v.n);if(!seen.has(k)){seen.add(k);q.push(v.n);}}
 const trace=(...es)=>es.reduce((s,e)=>{const v=step(s,e);check(s,e,v);return v.n;},init);
 const max=trace(["advance",1],["advance",2],["admit"]);assert(step(max,["advance",3]).status==="generation_exhausted","exhaustion");
 const live=trace(["admit"],["claim"]);assert(step(live,["advance",1]).status==="execution_retained","retained");
 const closed=trace(["close"]);assert(step(closed,["advance",2]).status==="closed","closed precedence");
 assert(step(live,["advance",2]).status==="stale_generation","stale precedence");
 const pending=trace(["admit"]);assert(trace(["admit"],["advance",1]).returned===1,"pending clear");
 const mutations=[[max,["advance",3],{status:"advanced",n:{...max,g:1,pending:0,returned:max.returned+max.pending}}],[live,["advance",1],{status:"advanced",n:{...live,g:2}}],[closed,["advance",2],{status:"stale_generation",n:closed}],[pending,["advance",2],{status:"stale_generation",n:{...pending,pending:0,returned:1}}]];
 for(const [s,e,v] of mutations){let rejected=false;try{check(s,e,v);}catch{rejected=true;}assert(rejected,"mutation survived");}
 return {subject:"bounded_generation_advancement_reference",states:seen.size,transitions,advance_status_counts:statuses,trace_controls:5,mutation_controls:4,backend_refinement:"NOT_PROVEN"};
}
console.log(JSON.stringify(verifyAdvance()));

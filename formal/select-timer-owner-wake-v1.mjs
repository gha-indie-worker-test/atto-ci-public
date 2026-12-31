// MODEL_ONLY: serialized finite reference, not implementation refinement.
// Bounds: two generations, discrete monotone time 0..3, one channel offer and one timer.
// Producer events are advisory; only owner scan may commit. Poke is spurious readiness.
// No weak-memory or fairness claim; abstract generation reset models a new logical wait.
function verifyTimerOwnerWake(){
 const init=(g=1,t=0)=>({g,t,d:t+1,clock:'armed',phase:'idle',queue:0,dirty:false,scanned:false,ready:false,offered:0,consumed:0,decision:'pending',commitTime:-1});
 const actions=['tick','poke','offer','claim','deliver','drain','dispatch','scan','finish','stop','rearm','stale'];
 function notify(s,m){if(s.decision!=='pending')return;if(m==='lost-dirty'&&s.phase==='running')return;s.dirty=true;if(s.phase==='idle'){s.phase='queued';s.queue=1;}else if(m==='duplicate-queue'&&s.phase==='queued')s.queue++;}
 function step(s,a,m){let n={...s};switch(a){
 case 'tick':if(s.t<3)n.t++;break;
 case 'poke':notify(n,m);break;
 case 'offer':if(s.decision==='pending'&&!s.offered){n.offered=1;n.ready=true;notify(n,m);}break;
 case 'claim':if(s.clock==='armed'&&(s.t>=s.d||m==='early-timer'))n.clock='claimed';break;
 case 'deliver':if(s.clock==='claimed'){n.clock='delivered';notify(n,m);}break;
 case 'drain':if(s.clock==='delivered')n.clock='off';break;
 case 'dispatch':if(s.phase==='queued'){n.phase='running';n.queue--;n.dirty=false;n.scanned=false;}break;
 case 'scan':if(s.phase==='running'&&!s.scanned){n.scanned=true;if(s.decision==='pending'||m==='commit-after-stop'&&s.decision==='cancel'){
 if(s.ready){n.decision='channel';n.ready=false;n.consumed++;n.commitTime=s.t;}
 else if(s.t>=s.d||m==='early-timer'&&s.clock==='delivered'){n.decision='timeout';n.commitTime=s.t;}
 if(n.decision!=='pending'&&n.clock==='armed')n.clock='off';
 }}break;
 case 'finish':if(s.phase==='running'&&s.scanned){if(s.decision==='pending'&&s.dirty&&m!=='drop-dirty-on-finish'){n.phase='queued';n.queue=1;}else{n.phase='idle';n.queue=0;n.dirty=false;}n.scanned=false;}break;
 case 'stop':if(s.decision==='pending'){n.decision='cancel';if(s.clock==='armed')n.clock='off';}break;
 case 'rearm':if(s.g<2&&s.t<3&&s.decision!=='pending'&&s.phase==='idle'&&(s.clock==='off'||m==='early-rearm'))n=init(s.g+1,s.t);break;
 case 'stale':if(s.g===2&&m==='stale-wake')notify(n,m);break;
 }return n;}
 function invariant(s,n,a){const fail=x=>{throw Error(x)};
 if(n.queue!==(n.phase==='queued'?1:0))fail('single physical queued wake');
 if(n.offered!==n.consumed+Number(n.ready)||n.consumed>1)fail('channel conservation');
 if((n.decision==='channel')!==(n.consumed===1))fail('single channel commit');
 if(n.decision==='timeout'&&n.commitTime<n.d)fail('early timeout');
 if(n.decision==='pending'&&(n.ready||n.clock==='delivered'||n.clock==='off'&&n.t>=n.d)){
 if(n.phase==='idle'||n.phase==='running'&&n.scanned&&!n.dirty)fail('lost owner wake');}
 if(n.g===s.g&&s.decision!=='pending'&&s.decision!==n.decision)fail('terminal mutation');
 if(n.g!==s.g&&(s.clock!=='off'||s.phase!=='idle'||s.decision==='pending'))fail('rearm before physical retirement');
 if(a==='stale'&&JSON.stringify(s)!==JSON.stringify(n))fail('stale wake changes current generation');
 if(n.g===s.g&&n.consumed!==s.consumed&&(a!=='scan'||s.phase!=='running'||s.decision!=='pending'))fail('commit outside owner lane');
 }
 function explore(m='none'){const initial=init(),key=s=>JSON.stringify(s),seen=new Set([key(initial)]),q=[{s:initial,path:[]}];let edges=0,late=0,rearm=0,timeout=0,stop=0;
 for(let i=0;i<q.length;i++){if(q.length>100000)throw Error('state budget');const {s,path}=q[i];for(const a of actions){const n=step(s,a,m);edges++;try{invariant(s,n,a)}catch(e){return {failure:e.message,path:[...path,a]};}if(a==='deliver'&&s.clock==='claimed'&&s.decision!=='pending')late++;if(n.g!==s.g)rearm++;if(s.decision==='pending'&&n.decision==='timeout')timeout++;if(s.decision==='pending'&&n.decision==='cancel')stop++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,path:[...path,a]});}}}return {states:seen.size,edges,late,rearm,timeout,stop};}
 const baseline=explore();if(baseline.failure||!baseline.late||!baseline.rearm||!baseline.timeout||!baseline.stop)throw Error(JSON.stringify(baseline));const mutations={};for(const m of ['lost-dirty','duplicate-queue','early-timer','commit-after-stop','drop-dirty-on-finish','early-rearm','stale-wake']){const r=explore(m);if(!r.failure)throw Error('undetected mutant '+m);mutations[m]=r;}return {baseline,mutations};
}
console.log(JSON.stringify(verifyTimerOwnerWake(),null,2));

// MODEL_ONLY: bounded serialized identity refinement, not runtime proof.
console.log(JSON.stringify((function verify(){
 const [U,V,Q,H,P,D,A,B,X,F,RP,RD]=Array.from({length:12},(_,i)=>i);
 const width=3,capacity=2,handlers=2,maxEpoch=1;
 const live=x=>x>=V&&x<=D,accepted=x=>[Q,H,P,D,A,X,F,RP,RD].includes(x),terminal=x=>x>=A;
 const rank=x=>[0,0,4,3,2,1,0,0,0,0,0,0][x],count=(s,p)=>s.filter(p).length;
 const initial={epoch:0,mode:0,stages:Array(width*2).fill(U)};
 const key=s=>[s.epoch,s.mode,...s.stages].join(',');
 const check=(p,msg)=>{if(!p)throw Error(msg)};
 function step(s,event){
  const [op,e,id]=event;if(e!==s.epoch)return s;
  const i=e*width+id,x=s.stages[i],a=s.stages.slice(e*width,(e+1)*width);
  const t={...s,stages:s.stages.slice()},set=y=>{t.stages[i]=y;return t};
  switch(op){
   case 'reserve':if(s.mode===0&&x===U&&count(a,live)<capacity)return set(V);break;
   case 'commit':if(s.mode===0&&x===V)return set(Q);break;
   case 'rollback':if(x===V)return set(B);break;
   case 'dispatch':if(s.mode!==2&&x===Q&&count(a,z=>z===H)<handlers)return set(H);break;
   case 'process':if(x===H)return set(P);break;
   case 'persist':if(s.mode!==2&&x===P)return set(D);break;
   case 'ack':if(s.mode!==2&&x===D)return set(A);break;
   case 'fail':if(x===H)return set(F);break;
   case 'retire_p':if(s.mode===2&&x===P)return set(RP);break;
   case 'retire_d':if(s.mode===2&&x===D)return set(RD);break;
   case 'close':if(s.mode===0){t.mode=1;t.stages=t.stages.map((z,j)=>Math.floor(j/width)===e&&z===V?B:z);return t}break;
   case 'abort':if(s.mode!==2){t.mode=2;t.stages=t.stages.map((z,j)=>Math.floor(j/width)!==e?z:z===V?B:z===Q?X:z);return t}break;
   case 'restart':if(s.mode!==0&&!a.some(live)&&e<maxEpoch){t.mode=0;t.epoch++;return t}break;
  }return s;
 }
 function validate(s,t,event){
  const [op,e,id]=event,i=e*width+id;
  const a=s.stages.slice(s.epoch*width,(s.epoch+1)*width),b=t.stages.slice(t.epoch*width,(t.epoch+1)*width);
  const changed=s.stages.flatMap((z,j)=>z!==t.stages[j]?[j]:[]);
  check(count(b,live)<=capacity,'capacity');check(count(b,z=>z===H)<=handlers,'handlers');
  check(t.mode===0||!b.includes(V),'closed reservation leak');check(t.mode!==2||!b.includes(Q),'abort queue leak');
  check(t.stages.every((z,j)=>Math.floor(j/width)>=t.epoch||!live(z)),'old live obligation');
  if(e!==s.epoch){check(key(s)===key(t),'stale event');return}
  if(key(s)===key(t))return;
  check(t.epoch===s.epoch+(op==='restart'?1:0),'epoch change');
  if(op==='restart')check(s.mode!==0&&!a.some(live)&&t.mode===0&&changed.length===0,'premature restart');
  else check(t.mode===(op==='close'?1:op==='abort'?2:s.mode),'mode change');
  const pairs={reserve:[U,V],commit:[V,Q],rollback:[V,B],dispatch:[Q,H],process:[H,P],persist:[P,D],ack:[D,A],fail:[H,F],retire_p:[P,RP],retire_d:[D,RD]};
  if(pairs[op]){
   check(changed.length===1&&changed[0]===i,'wrong identity');
   check(s.stages[i]===pairs[op][0]&&t.stages[i]===pairs[op][1],'invalid stage');
   if(['reserve','commit'].includes(op))check(s.mode===0,'closed admission');
   if(['dispatch','persist','ack'].includes(op))check(s.mode!==2,'post-abort progress');
   if(['retire_p','retire_d'].includes(op))check(s.mode===2,'premature retirement');
  }
  if(op==='close'||op==='abort'){
   check(op==='close'?s.mode===0:s.mode!==2,'repeated shutdown mutation');
   for(let j=0;j<s.stages.length;j++){
    const z=s.stages[j],expected=Math.floor(j/width)!==e?z:z===V?B:op==='abort'&&z===Q?X:z;
    check(t.stages[j]===expected,'shutdown disposition');
   }
  }
  for(let j=0;j<s.stages.length;j++){
   if(terminal(s.stages[j]))check(s.stages[j]===t.stages[j],'terminal identity reuse');
   if(accepted(s.stages[j]))check(accepted(t.stages[j]),'accepted identity lost');
  }
  if(s.mode!==0&&op!=='restart')check(b.reduce((n,z)=>n+rank(z),0)<=a.reduce((n,z)=>n+rank(z),0),'shutdown rank');
  if(['dispatch','process','persist','ack','fail','retire_p','retire_d'].includes(op))check(b.reduce((n,z)=>n+rank(z),0)<a.reduce((n,z)=>n+rank(z),0),'productive rank');
 }
 const events=[];
 for(let e=0;e<=maxEpoch;e++){
  for(let i=0;i<width;i++)for(const op of ['reserve','commit','rollback','dispatch','process','persist','ack','fail','retire_p','retire_d'])events.push([op,e,i]);
  for(const op of ['close','abort','restart'])events.push([op,e,0]);
 }
 const seen=new Map([[key(initial),initial]]),queue=[initial],witnessed=new Set();let transitions=0;
 for(let k=0;k<queue.length;k++)for(const event of events){
  const s=queue[k],t=step(s,event);validate(s,t,event);transitions++;
  if(key(s)!==key(t))witnessed.add(event[0]);
  if(!seen.has(key(t))){seen.set(key(t),t);queue.push(t)}
 }
 check(witnessed.size===13,'vacuous operations');
 check(queue.some(s=>s.stages.filter(z=>z===H).length===2),'no parallel handlers');
 const mutations=[
  [initial,{...initial,stages:[A,U,U,U,U,U]},['ack',0,0]],
  [initial,{...initial,stages:[U,V,U,U,U,U]},['reserve',0,0]],
  [initial,{...initial,epoch:1},['restart',0,0]],
  [initial,{...initial,stages:[V,U,U,U,U,U]},['reserve',1,0]],
  [{...initial,stages:[A,U,U,U,U,U]},{...initial,stages:[V,U,U,U,U,U]},['reserve',0,0]],
  [{...initial,stages:[Q,V,U,U,U,U]},{...initial,mode:2,stages:[X,V,U,U,U,U]},['abort',0,0]]
 ];
 let detected=0;for(const [s,t,e] of mutations){try{validate(s,t,e)}catch{detected++}}
 check(detected===mutations.length,'mutation escaped');
 return {states:seen.size,transitions,mutation_controls:detected,operations:witnessed.size,capacity,handlers,identities_per_epoch:width,epochs:2,compiledGuestExecuted:false,nativeParityCertified:false};
})()));

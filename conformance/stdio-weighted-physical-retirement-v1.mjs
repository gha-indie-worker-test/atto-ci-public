function verifyWeightedStdio() {
  // Bounded sequential transition abstraction, not guest or scheduler refinement.
  const profiles=[{sizes:[0,1,2],cap:2,slots:2,pending:3,waiters:2},{sizes:[1,3,1],cap:3,slots:2,pending:4,waiters:2},{sizes:[0,0,1,2],cap:2,slots:1,pending:3,waiters:2}];
  function explore(p,mutant='') {
    const {sizes,cap,slots,pending,waiters}=p;
    const initial={phase:'open',st:sizes.map(()=> 'new'),q:[],w:[],active:-1,bytes:0,items:0,pbytes:0,accepted:[],delivered:[]};
    const copy=s=>JSON.parse(JSON.stringify(s)), sum=ids=>ids.reduce((n,i)=>n+sizes[i],0);
    const fits=(s,i)=>s.items<slots&&sizes[i]<=cap-s.bytes;
    const commit=(s,i)=>{s.q.push(i);s.st[i]='accepted';s.accepted.push(i);s.bytes+=sizes[i];s.items++;};
    const promote=s=>{while(s.phase==='open'&&s.w.length&&fits(s,s.w[0])){const i=s.w.shift();s.pbytes-=sizes[i];commit(s,i);}};
    const release=(s,i)=>{s.bytes-=sizes[i];s.items--;};
    const check=s=>{
      const retained=[...s.q,...(s.active<0?[]:[s.active])];
      if(s.bytes!==sum(retained)||s.items!==retained.length||s.pbytes!==sum(s.w))return 'physical credit conservation';
      if(s.bytes<0||s.bytes>cap||s.items<0||s.items>slots||s.pbytes<0||s.pbytes>pending||s.w.length>waiters)return 'quota';
      if([retained,s.w,s.accepted,s.delivered].some(a=>new Set(a).size!==a.length))return 'duplicate';
      if(s.w.some(i=>retained.includes(i)))return 'double occupancy';
      if(s.phase!=='open'&&s.w.length)return 'sealed waiter';
      if(s.phase==='failed'&&s.q.length)return 'failed queued';
      if(s.phase==='open'&&s.w.length&&fits(s,s.w[0]))return 'stranded fitting FIFO head';
      if(s.delivered.some((i,k)=>s.accepted[k]!==i))return 'delivery order';
      if(s.phase!=='failed'&&JSON.stringify(s.accepted)!==JSON.stringify([...s.delivered,...(s.active<0?[]:[s.active]),...s.q]))return 'accepted FIFO conservation';
      for(let i=0;i<sizes.length;i++){
        if(s.w.includes(i)!==(s.st[i]==='pending'))return 'wait ownership';
        if(s.delivered.includes(i)!==(s.st[i]==='delivered'))return 'delivery ownership';
        if(s.st[i]==='accepted'&&!retained.includes(i))return 'lost accepted record';
        if(retained.includes(i)&&s.st[i]!== (s.phase==='failed'?'failed':'accepted'))return 'retained record state';
      }
      return null;
    };
    const edges=s=>{
      const out=[];const add=(label,f)=>{const t=copy(s);f(t);out.push([label,t]);};
      for(let i=0;i<sizes.length;i++){
        if(s.st[i]==='new')add('submit '+i,t=>{
          if(t.phase!=='open'){t.st[i]='denied';return;}
          if(sizes[i]>cap){t.st[i]='denied';return;}
          if((!t.w.length||mutant==='bypass')&&fits(t,i)){commit(t,i);return;}
          if(t.w.length>=waiters||sizes[i]>pending-t.pbytes){t.st[i]='denied';return;}
          t.w.push(i);t.pbytes+=sizes[i];t.st[i]='pending';
        });
        if(s.st[i]==='pending')add('cancel '+i,t=>{t.w.splice(t.w.indexOf(i),1);t.pbytes-=sizes[i];t.st[i]='cancelled';if(mutant!=='no-cancel-promote')promote(t);});
      }
      if(s.active<0&&s.q.length)add('start sink',t=>{t.active=t.q.shift();if(mutant==='early-start-release')release(t,t.active);});
      if(s.active>=0)add('physical sink retires',t=>{
        const i=t.active;t.active=-1;release(t,i);
        if(t.phase!=='failed'||mutant==='late-success'){t.st[i]='delivered';t.delivered.push(i);}
        promote(t);
      });
      if(s.phase==='open')add('seal',t=>{t.phase='sealed';for(const i of t.w)t.st[i]='denied';t.w=[];t.pbytes=0;});
      if(s.phase!=='failed'&&(s.phase==='open'||s.items>0))add('abort',t=>{
        t.phase='failed';for(const i of t.w)t.st[i]='denied';t.w=[];t.pbytes=0;
        for(const i of t.q){t.st[i]='failed';release(t,i);}t.q=[];
        if(t.active>=0){t.st[t.active]='failed';if(mutant==='early-abort-release')release(t,t.active);}
      });
      return out;
    };
    const queue=[[initial,[]]],seen=new Set([JSON.stringify(initial)]);let transitions=0,activeFailed=0,cancelPromotions=0;
    for(let k=0;k<queue.length;k++){
      const [s,trace]=queue[k];
      if(s.phase==='failed'&&s.active>=0)activeFailed++;
      for(const [label,t] of edges(s)){
        transitions++;
        const err=check(t);
        if(err)return {error:err,trace:[...trace,label]};
        if(s.phase==='failed'&&t.delivered.length!==s.delivered.length)return {error:'late success after abort',trace:[...trace,label]};
        if(label.startsWith('submit')&&s.w.length&&t.accepted.length>s.accepted.length)return {error:'FIFO bypass',trace:[...trace,label]};
        if(label.startsWith('cancel')&&t.accepted.length>s.accepted.length)cancelPromotions++;
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push([t,[...trace,label]]);}
      }
    }
    return {states:seen.size,transitions,activeFailed,cancelPromotions};
  }
  const results=profiles.map(p=>({...p,...explore(p)}));
  if(results.some(r=>r.error)||!results.some(r=>r.activeFailed)||!results.some(r=>r.cancelPromotions))throw Error(JSON.stringify(results));
  const controls=['bypass','no-cancel-promote','early-start-release','early-abort-release','late-success'].map(mutant=>{
    const witness=profiles.map(p=>explore(p,mutant)).find(r=>r.error);
    if(!witness)throw Error('undetected mutant '+mutant);
    return {mutant,...witness};
  });
  return {profiles:results,controls,guestExecutions:0};
}
console.log(JSON.stringify(verifyWeightedStdio(), null, 2));

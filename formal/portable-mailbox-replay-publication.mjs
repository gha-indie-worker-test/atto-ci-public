// Bounded abstract publication model; serialized transitions, not compiler runtime refinement.
function publicationModel() {
  const initial={generation:1,next:0,pub:0,pending:[],queue:[],mapping:[],retired:[]};
  const actions=[{kind:"reserve"},{kind:"restart"}];
  for(let id=1;id<=3;id++) for(let generation=1;generation<=2;generation++)
    for(const kind of ["commit","rollback","deliver"]) actions.push({kind,id,generation});
  const key=s=>JSON.stringify(s);
  const clone=s=>JSON.parse(key(s));
  const same=(a,b)=>key(a)===key(b);
  const token=(generation,id)=>({generation,id});
  function invariant(s) {
    const active=[...s.pending,...s.queue];
    if(s.generation<1||s.generation>2||s.next<0||s.next>3||s.pub<0||s.pub>s.next)return false;
    const all=[...active,...s.retired].map(x=>x.id).sort((a,b)=>a-b);
    if(all.length!==s.next||all.some((id,i)=>id!==i+1))return false;
    if(active.some(x=>x.generation!==s.generation))return false;
    if(s.queue.some((x,i)=>x.serial<1||x.serial>s.pub||(i>0&&s.queue[i-1].serial>=x.serial)))return false;
    // The map contains exactly the live committed queue identities, not pending or retired IDs.
    return same(s.mapping,s.queue.map(x=>({generation:x.generation,serial:x.serial,id:x.id})));
  }
  function step(s,a) {
    const n=clone(s);
    if(a.kind==="reserve") {
      if(n.next===3||n.pending.length+n.queue.length===2)return n;
      n.pending.push(token(n.generation,++n.next));return n;
    }
    if(a.kind==="restart") {
      if(n.generation===2)return n;
      n.retired.push(...n.pending.map(x=>token(x.generation,x.id)),...n.queue.map(x=>token(x.generation,x.id)));
      n.pending=[];n.queue=[];n.mapping=[];n.generation++;n.pub=0;return n;
    }
    if(a.generation!==n.generation)return n;
    if(a.kind==="deliver") {
      const q=n.queue[0];
      if(!q||q.id!==a.id)return n;
      n.queue.shift();n.mapping.shift();n.retired.push(token(q.generation,q.id));return n;
    }
    const i=n.pending.findIndex(x=>x.id===a.id);
    if(i<0)return n;
    const [p]=n.pending.splice(i,1);
    if(a.kind==="rollback"){n.retired.push(p);return n;}
    const q={...p,serial:++n.pub};
    n.queue.push(q);n.mapping.push({generation:q.generation,serial:q.serial,id:q.id});return n;
  }
  function transition(s,a,t) {
    if(!invariant(t))return false;
    const p=s.pending.find(x=>x.id===a.id&&x.generation===a.generation);
    const q=s.queue[0];
    const allowed=a.kind==="reserve"?s.next<3&&s.pending.length+s.queue.length<2:
      a.kind==="restart"?s.generation<2:
      a.kind==="deliver"?!!q&&q.id===a.id&&q.generation===a.generation:!!p;
    if(!allowed)return same(s,t);
    if(a.kind==="reserve")return t.generation===s.generation&&t.next===s.next+1&&t.pub===s.pub&&same(t.pending,[...s.pending,token(s.generation,t.next)])&&same(t.queue,s.queue)&&same(t.retired,s.retired);
    if(a.kind==="restart")return t.generation===s.generation+1&&t.next===s.next&&t.pub===0&&!t.queue.length&&!t.pending.length&&same(t.retired,[...s.retired,...s.pending,...s.queue.map(x=>token(x.generation,x.id))]);
    if(t.generation!==s.generation||t.next!==s.next)return false;
    if(a.kind==="deliver")return t.pub===s.pub&&same(t.pending,s.pending)&&same(t.queue,s.queue.slice(1))&&same(t.retired,[...s.retired,token(q.generation,q.id)]);
    if(!same(t.pending,s.pending.filter(x=>x.id!==a.id)))return false;
    if(a.kind==="rollback")return t.pub===s.pub&&same(t.queue,s.queue)&&same(t.retired,[...s.retired,p]);
    return t.pub===s.pub+1&&same(t.queue,[...s.queue,{...p,serial:t.pub}])&&same(t.retired,s.retired);
  }
  const queue=[initial],seen=new Set([key(initial)]);
  let edges=0,stutters=0,commits=0,deliveries=0,restarts=0,rollbacks=0;
  for(let i=0;i<queue.length;i++) {
    const s=queue[i];if(!invariant(s))throw Error("state invariant");
    for(const a of actions){
      const t=step(s,a);edges++;
      if(!transition(s,a,t))throw Error("transition violation: "+key({s,a,t}));
      if(same(s,t))stutters++;else if(a.kind==="commit")commits++;else if(a.kind==="deliver")deliveries++;else if(a.kind==="restart")restarts++;else if(a.kind==="rollback")rollbacks++;
      if(!seen.has(key(t))){seen.add(key(t));queue.push(t);}
    }
  }
  const r=step(initial,{kind:"reserve"}), c=step(r,{kind:"commit",generation:1,id:1});
  const restarted=step(c,{kind:"restart"}), r2=step(restarted,{kind:"reserve"}), c2=step(r2,{kind:"commit",generation:2,id:2});
  const controls=[
    ["publish-at-reserve",initial,{kind:"reserve"},{...r,mapping:[{generation:1,serial:1,id:1}]}],
    ["commit-without-mapping",r,{kind:"commit",generation:1,id:1},{...c,mapping:[]}],
    ["retain-on-restart",c,{kind:"restart"},{...restarted,mapping:c.mapping}],
    ["stale-generation-dequeue",c2,{kind:"deliver",generation:1,id:2},step(c2,{kind:"deliver",generation:2,id:2})],
    ["rollback-publishes",r,{kind:"rollback",generation:1,id:1},{...step(r,{kind:"rollback",generation:1,id:1}),mapping:c.mapping}],
    ["dequeue-retains-mapping",c,{kind:"deliver",generation:1,id:1},{...step(c,{kind:"deliver",generation:1,id:1}),mapping:c.mapping}],
  ];
  for(const [name,s,a,t] of controls)if(transition(s,a,t))throw Error("surviving mutant "+name);
  if(!commits||!deliveries||!rollbacks||!restarts)throw Error("missing action coverage");
  return {states:seen.size,edges,stutters,commits,deliveries,restarts,rollbacks,negativeControls:controls.map(x=>x[0])};
}
console.log(JSON.stringify(publicationModel(),null,2));

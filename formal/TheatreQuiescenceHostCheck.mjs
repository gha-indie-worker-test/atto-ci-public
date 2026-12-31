// HOST_ONLY: differential compiled contract adapters; no Atto guest/runtime certification.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const CAP=2, MAX=3, EPOCH=1;
const initial={epoch:0,next:1,slots:[null,null],completed:[]};
const actions=[['restart',0,0]];
for(let i=0;i<CAP;i++){
  actions.push(['admit',i,0]);
  for(let id=0;id<=MAX+1;id++)for(const op of ['settle','cancel','quiesce','retire'])actions.push([op,i,id]);
}
const encode=s=>[s.epoch,s.next,...s.slots.map(p=>p?[p.id,p.epoch,p.phase,+p.quiet].join(','):'-'),s.completed.join(',')||'-'].join('\t');
function expected(s,[op,i,id]){
  const t=structuredClone(s), p=s.slots[i], deny=r=>[r,s];
  if(op==='restart'){
    if(s.epoch===EPOCH)return deny('epoch_exhausted');
    t.epoch++;
  }else if(op==='admit'){
    if(p)return deny('occupied');
    if(s.next>MAX)return deny('identity_exhausted');
    t.slots[i]={id:t.next++,epoch:s.epoch,phase:'live',quiet:false};
  }else{
    if(!p)return deny('empty');
    if(p.id!==id)return deny('stale_identity');
    const live=p.phase==='live', current=p.epoch===s.epoch;
    const guard={settle:[[live,'terminal'],[current,'stale_epoch']],cancel:[[live,'terminal']],quiesce:[[!p.quiet,'already_quiet'],[!live||!current,'still_live']],retire:[[p.quiet,'not_quiet']]};
    for(const [ok,reason] of guard[op])if(!ok)return deny(reason);
    if(op==='settle'){t.slots[i].phase='settled';t.completed.push(id);}
    if(op==='cancel')t.slots[i].phase='cancelled';
    if(op==='quiesce')t.slots[i].quiet=true;
    if(op==='retire')t.slots[i]=null;
  }
  return ['ok',t];
}
const states=[initial], seen=new Set([encode(initial)]), inputs=[], outputs=[], counts={};
for(let j=0;j<states.length;j++)for(const a of actions){
  const s=states[j], [r,t]=expected(s,a), k=encode(t);
  inputs.push(encode(s)+'\t'+a.join('\t'));outputs.push(r+'\t'+k);counts[r]=(counts[r]||0)+1;
  if(!seen.has(k)){seen.add(k);states.push(t);}
}
assert.equal(states.length,2236);assert.equal(inputs.length,96148);
const baseline={ok:5228,empty:16640,epoch_exhausted:1648,occupied:3640,stale_identity:58240,still_live:356,not_quiet:1998,stale_epoch:428,terminal:5712,already_quiet:1642,identity_exhausted:616};
assert.deepEqual(counts,baseline);
function run(mutant){
  const native=process.argv[2]==='--native';
  const command=native?process.argv[3]:'java';
  const args=native?[]:['-cp',process.argv[2]||'.','TheatreQuiescenceHost'];
  assert.ok(command,'adapter executable required');
  const child=spawnSync(command,[...args,...(mutant?[mutant]:[])],{input:inputs.join('\n')+'\n',encoding:'utf8',maxBuffer:32*1024*1024});
  if(child.error)throw child.error;
  assert.equal(child.status,0,child.stderr);assert.equal(child.signal,null);
  const actual=child.stdout.trimEnd().split('\n');assert.equal(actual.length,outputs.length);
  let mismatches=0, first=null;
  for(let i=0;i<outputs.length;i++)if(actual[i]!==outputs[i]){mismatches++;if(!first)first={input:inputs[i],expected:outputs[i],actual:actual[i]};}
  return {mismatches,first};
}
const positive=run('');assert.equal(positive.mismatches,0,JSON.stringify(positive.first));
const controls={};for(const m of ['wrong_id','stale_epoch','retire_without_ack']){controls[m]=run(m);assert.ok(controls[m].mismatches>0,m);}
console.log(JSON.stringify({scope:'HOST_ONLY',states:states.length,comparisons:inputs.length,outcomes:counts,positive,controls},null,2));

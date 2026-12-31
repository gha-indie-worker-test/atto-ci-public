// Bounded control-flow ownership verifier reference check, HOST ONLY.
// No compiler MIR or executable artifact is consumed by this model.
import test from 'node:test';
import assert from 'node:assert/strict';

function checkCfgLoanModel() {
  // State encoding: 0 absent, 1 owned, 2 owned with active loan.
  // Each node performs one operation. Invalid transitions and exits with
  // live obligations fail. Divergent paths establish safety, not liveness.
  const ops=['noop','acquire','loan','release','drop','suspend'];
  function transfer(op,state){
    switch(op){
      case 'noop':return state;
      case 'acquire':return state===0?1:-1;
      case 'loan':return state===1?2:-1;
      case 'release':return state===2?1:-1;
      case 'drop':return state===1?0:-1;
      case 'suspend':return state===2?-1:state;
    }
    throw Error('unknown operation');
  }
  // Candidate verifier: monotone union of incoming abstract states.
  function dataflow(edges,actions){
    const incoming=[1,0,0];
    let changed=true;
    while(changed){
      changed=false;
      for(let u=0;u<3;u++)for(let state=0;state<3;state++){
        if(!(incoming[u]&(1<<state)))continue;
        const out=transfer(actions[u],state);
        if(out<0||(!edges[u]&&out!==0))return false;
        for(let v=0;v<3;v++)if(edges[u]&(1<<v)){
          const next=incoming[v]|(1<<out);
          if(next!==incoming[v]){incoming[v]=next;changed=true}
        }
      }
    }
    return true;
  }
  // Independent concrete oracle: enumerate distinct execution states using
  // explicit owner/loan booleans rather than the abstract transfer table.
  function concrete(edges,actions){
    const queue=[[0,false,false]], seen=new Set(['0,false,false']);
    for(let i=0;i<queue.length;i++){
      let [u,owner,loan]=queue[i];
      switch(actions[u]){
        case 'acquire':if(owner)return false;owner=true;break;
        case 'loan':if(!owner||loan)return false;loan=true;break;
        case 'release':if(!loan)return false;loan=false;break;
        case 'drop':if(!owner||loan)return false;owner=false;break;
        case 'suspend':if(loan)return false;break;
        case 'noop':break;
      }
      if(!edges[u]&&owner)return false;
      for(let v=0;v<3;v++)if(edges[u]&(1<<v)){
        const next=[v,owner,loan],key=next.join(',');
        if(!seen.has(key)){seen.add(key);queue.push(next)}
      }
    }
    return true;
  }
  let cases=0,accepted=0,rejected=0;
  for(let mask=0;mask<512;mask++){
    const edges=[mask&7,(mask>>3)&7,(mask>>6)&7];
    for(const a of ops)for(const b of ops)for(const c of ops){
      const actions=[a,b,c],actual=dataflow(edges,actions),expected=concrete(edges,actions);
      if(actual!==expected)throw Error('abstract/concrete disagreement');
      cases++;if(actual)accepted++;else rejected++;
    }
  }
  // Ensure branches with unreleased loans and a loop with repeated acquire
  // are rejected; ensure release/drop and an owner-free cycle are admitted.
  const controls=[
    [[2,4,0],['acquire','loan','suspend'],false],
    [[1,0,0],['acquire','noop','noop'],false],
    [[2,4,0],['acquire','noop','drop'],true],
    [[2,4,1],['noop','noop','noop'],true],
    [[2,4,0],['acquire','loan','drop'],false],
    [[2,0,0],['acquire','noop','noop'],false]
  ];
  for(const [edges,actions,want] of controls)if(dataflow(edges,actions)!==want||concrete(edges,actions)!==want)throw Error('control mismatch');
  return {graphs:512,cases,accepted,rejected,controls:controls.length};
}

test('all three-block CFGs agree with independent ownership execution oracle', () => {
  assert.deepEqual(checkCfgLoanModel(), {"graphs":512,"cases":110592,"accepted":14962,"rejected":95630,"controls":6});
});

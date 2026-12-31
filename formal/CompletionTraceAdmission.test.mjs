import {checkCompletionTrace} from './CompletionTraceAdmission.mjs';
function verify(check) {
  const assert=(x,label)=>{if(!x)throw Error(label)};
  const names=["absent","queued","running","success","failure","cancelled"];
  const acts=["enqueue","start","succeed","fail","cancel"];
  const perm=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const schedules=[];
  function walk(arr,start,end){if(end===7){schedules.push(arr);return}for(let i=0;i<3;i++){let b=1<<i;if(!(start&b))walk([...arr,i],start|b,end);else if(!(end&b))walk([...arr,i+3],start,end|b)}}
  walk([],0,0);
  function oracle(s,a){switch(a){case 0:return s===0?1:s;case 1:return s===1?2:s;case 2:return s===2?3:s;case 3:return s===2?4:s;case 4:return s===1||s===2?5:s}}
  let histories=0,positive=0,negative=0;
  for(const e of schedules)for(let s=0;s<6;s++)for(let a=0;a<5;a++)for(let b=0;b<5;b++)for(let c=0;c<5;c++){
    const codes=[a,b,c],valid=new Set();
    for(const p of perm){
      if(p.some((i,k)=>p.slice(k+1).some(j=>e.indexOf(j+3)<e.indexOf(i))))continue;
      let state=s,mask=0;
      for(const i of p){let v=oracle(state,codes[i]);if(v!==state)mask|=1<<i;state=v}
      valid.add(8*state+mask)
    }
    for(let out=0;out<48;out++){
      const operations=codes.map((a,i)=>({id:"op"+i,slot:0,action:acts[a],changed:!!(out&(1<<i)),invoke:e.indexOf(i),respond:e.indexOf(i+3)}));
      const result=check({initial:[names[s]],final:[names[out>>3]],operations});
      assert(result.status===(valid.has(out)?"linearizable":"not_linearizable"),"oracle disagreement");
      if(valid.has(out)){positive++;assert(result.order.length===3,"missing witness")}else negative++;
    }histories++;
  }
  const base={initial:["running","running"],final:["success","failure"],operations:[{id:"a",slot:0,action:"succeed",changed:true,invoke:0,respond:3},{id:"b",slot:1,action:"fail",changed:true,invoke:1,respond:2}]};
  assert(check(base).status==="linearizable","two slot");
  assert(check({...base,final:["failure","success"]}).status==="not_linearizable","cross slot");
  assert(check(base,1).status==="inconclusive","budget");
  const mutations=[{...base,final:["alien","failure"]},{...base,operations:[base.operations[0],{...base.operations[1],id:"a"}]},{...base,operations:[base.operations[0],{...base.operations[1],invoke:0}]},{...base,operations:[{...base.operations[0],changed:1}]},{...base,operations:[{...base.operations[0],slot:2}]},{...base,operations:[{...base.operations[0],respond:0}]},{...base,operations:[{...base.operations[0],extra:true}]},{...base,operations:Array(17).fill(base.operations[0])}];
  for(const m of mutations)assert(check(m).status==="invalid","malformed accepted");
  assert(check({initial:["queued"],final:["queued"],operations:[]}).status==="linearizable","empty history");
  assert(check({initial:["queued"],final:["running"],operations:[]}).status==="not_linearizable","empty changed state");
  return {histories,positive,negative,malformed:mutations.length,additionalControls:5};
}
console.log(JSON.stringify(verify(checkCompletionTrace)));

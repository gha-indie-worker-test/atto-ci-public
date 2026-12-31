// Single static issue, forward DAG, one loan. Independent concrete path oracle; not compiler or loop proof.
function verify(){
  let graphs=0,scenarios=0,points=0,unionFalseAdmissions=0,unissued=0;
  const edges=[];for(let i=0;i<5;i++)for(let j=i+1;j<5;j++)edges.push([i,j]);
  for(let mask=0;mask<1024;mask++){
    const pred=Array.from({length:5},()=>[]);
    for(let i=0;i<10;i++)if(mask&(1<<i))pred[edges[i][1]].push(edges[i][0]);
    if(pred.slice(1).some(p=>!p.length))continue;
    graphs++;
    const paths=[[[0]]];
    for(let j=1;j<5;j++)paths.push(pred[j].flatMap(i=>paths[i].map(p=>[...p,j])));
    // A single static issue location, or no issuer. Kills can be on
    // different predecessor paths; do not generate and kill simultaneously.
    for(let issuer=-1;issuer<5;issuer++)for(let kills=0;kills<32;kills++){
      if(issuer>=0&&(kills&(1<<issuer)))continue;
      scenarios++;if(issuer<0)unissued++;
      const must=[],may=[];
      for(let j=0;j<5;j++){
        // Independent concrete path oracle: the latest issuer/kill event
        // on the prefix determines whether the loan is active at entry.
        const expected=paths[j].every(path=>{
          let last=-1;
          for(const i of path.slice(0,-1))if(i===issuer||(kills&(1<<i)))last=i;
          return issuer>=0&&last===issuer;
        });
        const entry=j!==0&&pred[j].every(i=>must[i]);
        const union=j!==0&&pred[j].some(i=>may[i]);
        if(entry!==expected)throw Error("all-path mismatch");
        if(union&&!expected)unionFalseAdmissions++;
        points++;
        must[j]=j===issuer||(!(kills&(1<<j))&&entry);
        may[j]=j===issuer||(!(kills&(1<<j))&&union);
      }
    }
  }
  if(graphs!==315||unionFalseAdmissions===0||unissued!==10080)throw Error("nonvacuity");
  return {graphs,scenarios,points,unionFalseAdmissions,unissued};
}
console.log(JSON.stringify(verify()));

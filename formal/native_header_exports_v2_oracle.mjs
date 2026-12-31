// Independent bounded host oracle for native_header_exports_v2.smt2.
// Model only; no compiler, loader, guest, or cryptographic proof.
function verify() {
  const fail=(s)=>{throw Error(s)};
  const entries=[[0,0]];
  for(let i=1;i<=3;i++)for(let t=1;t<=7;t++)entries.push([i,t]);
  const slot=([i,t])=>(i===0&&t===0)||(Number.isInteger(i)&&i>=1&&i<=3&&Number.isInteger(t)&&t>=1&&t<=7);
  const lookup=(rows,id)=>rows.find(r=>r[0]===id)?.[1]??0;
  const admit=(rows,a,b,bound,schema,mode="normal")=> {
    const ids=rows.filter(r=>r[0]!==0).map(r=>r[0]);
    return (mode==="ignore-bound"||bound)&&(mode==="ignore-schema"||schema)&&rows.every(slot)&&(mode==="ignore-duplicates"||new Set(ids).size===ids.length)&&(mode==="ignore-tags"?lookup(rows,1)!==0&&lookup(rows,2)!==0:lookup(rows,1)===a&&lookup(rows,2)===b);
  };
  // Independent relational oracle: reject malformed slots, then require one
  // matching row for each required export and at most one row per identity.
  const oracle=(rows,a,b,bound,schema)=>{
    if(!bound||!schema)return false;
    if(rows.some(([id,tag])=>id===0?tag!==0:![1,2,3].includes(id)||![1,2,3,4,5,6,7].includes(tag)))return false;
    for(const id of [1,2,3])if(rows.filter(r=>r[0]===id).length>1)return false;
    return rows.filter(r=>r[0]===1&&r[1]===a).length===1&&rows.filter(r=>r[0]===2&&r[1]===b).length===1;
  };
  let cases=0,accepted=0,swaps=0,extensions=0,changed=0;
  const mutants={"ignore-bound":0,"ignore-schema":0,"ignore-duplicates":0,"ignore-tags":0};
  for(const x of entries)for(const y of entries)for(const z of entries)for(let a=1;a<=7;a++)for(let b=1;b<=7;b++){
    const rows=[x,y,z];
    for(const bound of [false,true])for(const schema of [false,true]){
      const actual=admit(rows,a,b,bound,schema), expected=oracle(rows,a,b,bound,schema);
      cases++;if(actual!==expected)fail("oracle disagreement");
      for(const m of Object.keys(mutants))if(admit(rows,a,b,bound,schema,m)!==expected)mutants[m]++;
      if(!actual)continue;
      accepted++;
      for(const p of [[y,x,z],[x,z,y]]){swaps++;if(!admit(p,a,b,bound,schema))fail("permutation");}
      for(let i=0;i<3;i++){
        if(rows[i][0]===0){
          for(let tag=1;tag<=7;tag++){
            const p=rows.map((r,j)=>i===j?[3,tag]:r);extensions++;
            if(!admit(p,a,b,true,true))fail("additive export");
          }
        }
        if(rows[i][0]===1||rows[i][0]===2){
          for(let tag=1;tag<=7;tag++)if(tag!==rows[i][1]){
            const p=rows.map((r,j)=>i===j?[r[0],tag]:r);changed++;
            if(admit(p,a,b,true,true))fail("changed contract");
          }
        }
      }
    }
  }
  const malformed=[[0,1],[1,0],[4,1],[3,8],[-1,1],[1,-1]];
  for(const z of malformed)if(admit([[1,1],[2,1],z],1,1,true,true)||oracle([[1,1],[2,1],z],1,1,true,true))fail("malformed slot");
  if(cases!==2087008||accepted!==2352||Object.values(mutants).some(n=>n===0))fail("coverage or mutation failure: "+JSON.stringify({cases,accepted,mutants}));
  return {cases,accepted,swaps,extensions,changed,malformed:malformed.length,mutants};
}
console.log(JSON.stringify(verify()));

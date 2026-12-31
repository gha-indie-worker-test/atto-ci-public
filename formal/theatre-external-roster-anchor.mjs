// MODEL ONLY: exact external roster anchor admission; no cryptographic, durability or Raft refinement claim.
function model(){
  // Symbolic collision-free body hashes; signatures are trusted booleans.
  // Two independently signed competing histories, up to three descriptors.
  const records=[{id:1,version:1,parent:0},{id:2,version:1,parent:0},{id:3,version:2,parent:1},{id:4,version:2,parent:2},{id:5,version:3,parent:3},{id:6,version:3,parent:4}];
  const byId=new Map(records.map(r=>[r.id,r]));
  const anchors=[{version:0,digest:0},...records.map(r=>({version:r.version,digest:r.id}))];
  // Independent oracle: reconstruct backwards from the externally pinned
  // body identity, never consult candidate local ordering or parent metadata.
  function oracle(rows,tip){
    const want=[];let id=tip.digest;
    while(id){const r=byId.get(id);if(!r)return false;want.unshift(id);id=r.parent;}
    return want.length===tip.version&&rows.length===want.length&&rows.every((r,i)=>r.id===want[i]&&r.row===i+1&&r.signed);
  }
  function admit(rows,tip,mutant){
    if(mutant==="lower-floor"){if(rows.length>tip.version)return false;}
    else if(mutant==="allow-unanchored-suffix"){if(rows.length<tip.version)return false;}
    else if(rows.length!==tip.version)return false;
    let prev=0,version=0;
    for(const row of rows){
      version++;const body=byId.get(row.id);
      if(!body)return false;
      if(mutant!=="skip-row"&&(row.row!==version||body.version!==version))return false;
      if(mutant!=="skip-signature"&&!row.signed)return false;
      if(mutant!=="skip-parent"&&body.parent!==prev)return false;
      prev=body.id;
    }
    if(mutant==="lower-floor"||mutant==="allow-unanchored-suffix"||mutant==="skip-tip-digest")return true;
    return prev===tip.digest;
  }
  const mutants=["lower-floor","allow-unanchored-suffix","skip-tip-digest","skip-signature","skip-parent","skip-row"];
  const witnesses={};let cases=0,accepted=0;
  const choices=records.flatMap(r=>[true,false].flatMap(signed=>[1,2,3].map(row=>({id:r.id,signed,row}))));
  function visit(rows){
    for(const tip of anchors){
      const expected=oracle(rows,tip),actual=admit(rows,tip,"none");
      cases++;if(expected!==actual)throw Error("anchor mismatch "+JSON.stringify({rows,tip}));
      if(actual)accepted++;
      for(const m of mutants)if(!witnesses[m]&&admit(rows,tip,m)!==expected)witnesses[m]={rows,tip,expected};
    }
    if(rows.length<3)for(const next of choices)visit([...rows,next]);
  }
  visit([]);
  if(accepted!==7||Object.keys(witnesses).length!==mutants.length)throw Error("missing positive or mutation witness");
  return {cases,accepted,rejected:cases-accepted,mutants:Object.keys(witnesses).sort(),guestExecuted:0};
}
console.log('THEATRE_EXTERNAL_ROSTER_ANCHOR_PASS '+JSON.stringify(model()));

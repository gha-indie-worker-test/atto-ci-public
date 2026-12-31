// Standalone reference, not production compiler or runtime verification.
function admitted(x,y,a,m,distinct) {
  return distinct && [x,y,a,m].every(v=>typeof v==="bigint") && m>=0n && x>=0n && y>=0n && a>=0n && x<=m && y<=m && a<=m && a<=x && a<=m-y;
}

function specification(x,y,a,m,distinct,u,v) {
  return admitted(x,y,a,m,distinct) && typeof u==="bigint" && typeof v==="bigint" &&
    u>=0n && u<=m && v>=0n && v<=m && u+a===x && v-a===y && u+v===x+y;
}

function candidate(x,y,a,m,distinct) {
  return admitted(x,y,a,m,distinct) ? [x-a,y+a] : null;
}

function selfTest() {
  function check(ok,what){if(!ok)throw Error(what)}
  const m=8n; let inputs=0,success=0,relations=0;
  for(let x=-1n;x<=m+1n;x++)for(let y=-1n;y<=m+1n;y++)for(let a=-1n;a<=m+1n;a++)for(const distinct of [false,true]){
    inputs++;
    // Independent finite success-domain oracle: compute mathematical candidate first, then check ranges.
    const valid=distinct&&[x,y,a,x-a,y+a].every(n=>n>=0n&&n<=m);
    const got=candidate(x,y,a,m,distinct);
    check((got!==null)===valid,"admission mismatch");
    if(valid){
      success++; check(specification(x,y,a,m,distinct,...got),"postcondition");
      let matches=0;
      for(let u=0n;u<=m;u++)for(let v=0n;v<=m;v++){
        relations++; if(specification(x,y,a,m,distinct,u,v))matches++;
      }
      check(matches===1,"existence or uniqueness");
    }
  }
  const max=(1n<<63n)-1n;
  const boundary=[
    [max,0n,max,true,[0n,max]],
    [max,max,0n,true,[max,max]],
    [0n,max,0n,true,[0n,max]],
    [1n,max,1n,true,null],
    [0n,0n,1n,true,null],
    [max,0n,0n,false,null],
    [-1n,0n,0n,true,null],
    [max+1n,0n,0n,true,null]
  ];
  for(const [x,y,a,d,want] of boundary){
    const got=candidate(x,y,a,max,d);
    check(want===null?got===null:got!==null&&got[0]===want[0]&&got[1]===want[1],"i64 boundary");
    if(got)check(specification(x,y,a,max,d,...got),"i64 relation");
  }
  const mutants=[[10n,4n],[7n,4n],[10n,7n],[0n,0n],[8n,6n],[13n,1n]];
  for(const pair of mutants)check(!specification(10n,4n,3n,max,true,...pair),"accepted defective result");
  check(8n+6n===10n+4n,"conservation-only counterexample");
  check(!admitted(1,0n,0n,max,true),"number coercion");
  // Affine coefficient identities: coordinates [x,y,a,M].
  const rows=[[1n,0n,-1n,0n],[-1n,0n,0n,1n],[0n,1n,0n,0n],[0n,0n,1n,0n],[0n,-1n,-1n,1n]];
  const certs=[
    [[1,0,0,0,0],[1n,0n,-1n,0n]],
    [[0,1,0,1,0],[-1n,0n,1n,1n]],
    [[0,0,1,1,0],[0n,1n,1n,0n]],
    [[0,0,0,0,1],[0n,-1n,-1n,1n]]
  ];
  function combination(weights,goal){
    return weights.every(w=>Number.isSafeInteger(w)&&w>=0)&&goal.every((g,j)=>rows.reduce((acc,row,i)=>acc+row[j]*BigInt(weights[i]),0n)===g);
  }
  for(const [weights,goal] of certs)check(combination(weights,goal),"invalid range identity");
  check(!combination([0,1,0,0,0],certs[1][1]),"omitted amount assumption accepted");
  check(!combination([-1,0,0,0,0],[-1n,0n,1n,0n]),"negative coefficient accepted");
  return {inputs,success,relations,boundaries:boundary.length,mutants:mutants.length,affineIdentities:certs.length,certificateNegativeControls:2};
}

console.log(JSON.stringify(selfTest()));

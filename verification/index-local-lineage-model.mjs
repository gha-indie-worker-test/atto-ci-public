// Bounded lexical admission and binding-level lineage reference.
// This is not a proof of CFG/SSA reaching definitions or of the C# producer.
function runModel(){
  const names=['x','y'], expressions=[[],['x'],['y'],['x','x'],['x','y'],['y','x'],['y','y']];
  const actions=['let','val','set'].flatMap(op=>names.flatMap(name=>expressions.map(reads=>({op,name,reads}))));
  const require=(ok,why)=>{if(!ok)throw Error(why)};
  function project(stmts,ret,mode='correct'){
    const scope=new Map(),rows=[];
    function value(reads,dst){
      for(const key of reads){
        if(!scope.has(key))return false;
        rows.push(['read',key]);
      }
      for(const key of new Set(reads))rows.push(['flow',dst,key,reads.length===1?'copy':'derived']);
      return true;
    }
    function fail(){return mode==='prefix-leak'?rows:null;}
    for(const {op,name,reads} of stmts){
      if(op==='set'){
        if(!scope.has(name)||(!scope.get(name)&&mode!=='ignore-immutable'))return fail();
      }else{
        if(scope.has(name))return fail();
        if(mode==='early-binding')scope.set(name,op==='let');
        rows.push(['binding',name,op==='let']);
      }
      if(!value(reads,name))return fail();
      rows.push(['write',name]);
      if(op!=='set')scope.set(name,op==='let');
    }
    if(!value(ret,'return'))return fail();
    return rows;
  }
  function oracle(stmts,ret){
    const declarations=stmts.map((s,i)=>({...s,i})).filter(s=>s.op!=='set');
    const prior=(key,i)=>declarations.filter(d=>d.i<i&&d.name===key);
    if(new Set(declarations.map(d=>d.name)).size!==declarations.length)return null;
    const commands=[...stmts.map((s,i)=>({...s,i})),{op:'return',name:'return',reads:ret,i:stmts.length}];
    for(const s of commands){
      if(s.op==='set'&&prior(s.name,s.i).filter(d=>d.op==='let').length!==1)return null;
      if(s.reads.some(k=>prior(k,s.i).length!==1))return null;
    }
    return commands.flatMap(s=>[
      ...(['let','val'].includes(s.op)?[['binding',s.name,s.op==='let']]:[]),
      ...s.reads.map(k=>['read',k]),
      ...names.filter(k=>s.reads.includes(k)).sort((a,b)=>s.reads.indexOf(a)-s.reads.indexOf(b)).map(k=>['flow',s.name,k,s.reads.length===1?'copy':'derived']),
      ...(s.op==='return'?[]:[['write',s.name]])
    ]);
  }
  let worlds=0,accepted=0,denied=0;
  const witnesses={'early-binding':0,'ignore-immutable':0,'prefix-leak':0};
  function visit(stmts){
    for(const ret of expressions){
      const expected=oracle(stmts,ret),actual=project(stmts,ret);
      require(JSON.stringify(actual)===JSON.stringify(expected),'oracle mismatch');
      worlds++;if(actual===null)denied++;else accepted++;
      for(const m of Object.keys(witnesses)){
        if(JSON.stringify(project(stmts,ret,m))!==JSON.stringify(expected))witnesses[m]++;
      }
    }
    if(stmts.length<3)for(const a of actions)visit([...stmts,a]);
  }
  visit([]);
  require(Object.values(witnesses).every(n=>n>0),'undetected mutant');
  // Binding-level facts cannot be used as a proof that a particular write
  // reaches a read. The same graph can represent a different final value.
  const left=[{op:'let',name:'x',reads:[],literal:0},{op:'set',name:'x',reads:[],literal:1}];
  const right=[{op:'let',name:'x',reads:[],literal:0},{op:'set',name:'x',reads:[],literal:2}];
  function evalLiterals(stmts){
    const values=new Map();
    for(const s of stmts){
      require(s.reads.length===0&&Number.isSafeInteger(s.literal),'literal witness domain');
      values.set(s.name,s.literal);
    }
    return values.get('x');
  }
  require(JSON.stringify(project(left,['x']))===JSON.stringify(project(right,['x'])),'same relation shape');
  require(evalLiterals(left)===1&&evalLiterals(right)===2,'different actual final value');
  return {worlds,accepted,denied,witnesses,scope:'bounded binding-level relation; not SSA'};
}
console.log(JSON.stringify(runModel()));

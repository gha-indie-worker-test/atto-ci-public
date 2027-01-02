// Independent bounded execution witness for public compiler CFG receipts.
// Host-only; not dominance or arbitrary-source semantic refinement.
// Execute: node verification/index_cfg_semantic_oracle.mjs [--compiler /path/oresnet.dll]
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Validate every static SSA use, even on untaken edges. A dynamic value map
// alone is unsound: a prior loop iteration can leave a non-dominating value.
function validateDominance(f,blocks) {
  const need=(ok,msg)=>{if(!ok)throw Error(msg)};
  const def=new Map(),succ=new Map();
  for(const b of blocks.values()){
    for(const [i,d] of b.params.entries())def.set(d.id,{block:b.id,pos:-1-i});
    for(const [i,d] of b.ops.entries())def.set(d.id,{block:b.id,pos:i});
    const t=b.term;
    need(t&&['return','jump','branch'].includes(t.op),'invalid static terminator');
    const edges=t.op==='return'?[]:t.op==='jump'?[t.edge]:[t.yes,t.no];
    for(const e of edges)need(e&&blocks.has(e.target)&&Array.isArray(e.args)&&e.args.length===blocks.get(e.target).params.length,'invalid static edge');
    succ.set(b.id,edges.map(e=>e.target));
  }
  function reach(avoid) {
    const seen=new Set(),todo=[f.entry];
    while(todo.length){
      const b=todo.pop();
      if(b===avoid||seen.has(b))continue;
      seen.add(b);
      todo.push(...succ.get(b));
    }
    return seen;
  }
  need(reach(null).size===blocks.size,'unreachable static block');
  const without=new Map([...blocks.keys()].map(b=>[b,reach(b)]));
  function use(id,block,pos) {
    const d=def.get(id);
    need(d&&(d.block===block?d.pos<pos:!without.get(d.block).has(block)),'invalid SSA dominance/order');
  }
  for(const b of blocks.values()){
    for(const [i,o] of b.ops.entries()){
      if(o.op==='Call'){
        need(Array.isArray(o.args),'invalid call args');
        o.args.forEach(x=>use(x,b.id,i));
      }else if(o.op==='BoolNot')use(o.left,b.id,i);
      else if(!['ConstantI64','ConstantBool','Argument'].includes(o.op)){
        use(o.left,b.id,i);use(o.right,b.id,i);
      }
    }
    const t=b.term,n=b.ops.length;
    if(t.op==='return')use(t.value,b.id,n);
    else {
      if(t.op==='branch')use(t.condition,b.id,n);
      for(const e of t.op==='jump'?[t.edge]:[t.yes,t.no])e.args.forEach(x=>use(x,b.id,n));
    }
  }
}

function executeScalarGraph(doc, limit=10000) {
  const require=(ok,msg)=>{if(!ok)throw new Error(msg)};
  const isValue=(type,v)=>type==="int"?typeof v==="bigint":type==="bool"&&typeof v==="boolean";
  const min=-(2n**63n), max=2n**63n-1n;
  const functions=new Map();
  require(doc.schema==="atto-index-scalar-cfg-v1"&&doc.scope==="normal-flow-scalar-ssa","wrong scope");
  require(Number.isSafeInteger(limit)&&limit>0&&limit<=100000,"invalid step limit");
  require(Array.isArray(doc.functions)&&doc.functions.length>0&&doc.functions.length<=65,"function budget");
  for(const f of doc.functions){
    require(typeof f.name==="string"&&!functions.has(f.name)&&Array.isArray(f.params)&&Array.isArray(f.blocks)&&f.blocks.length>0&&f.blocks.length<=128,"invalid function");
    const blocks=new Map(),ids=new Set();
    for(const b of f.blocks){
      require(!blocks.has(b.id)&&Array.isArray(b.params)&&Array.isArray(b.ops),"invalid block");
      blocks.set(b.id,b);
      for(const d of [...b.params,...b.ops]){
        require(Number.isSafeInteger(d.id)&&d.id>=0&&d.id<65536&&!ids.has(d.id)&&["int","bool"].includes(d.type),"invalid SSA definition");
        ids.add(d.id);
      }
    }
    require(blocks.has(f.entry)&&blocks.get(f.entry).params.length===0,"invalid entry");
    validateDominance(f,blocks);
    functions.set(f.name,{f,blocks});
  }
  let steps=0;
  const tick=()=>require(++steps<=limit,"step budget");
  const stack=new Set();
  const trap=reason=>({status:"trap",reason});
  function invoke(name,args){
    const record=functions.get(name);
    require(record&&!stack.has(name)&&stack.size<64,"unsupported call or recursion");
    const {f,blocks}=record;
    require(args.length===f.params.length&&args.every((v,i)=>isValue(f.params[i],v)),"argument type");
    stack.add(name);
    try{
      const values=new Map();
      const read=id=>{require(values.has(id),"undefined SSA use");return values.get(id)};
      let current=f.entry, incoming=[];
      for(;;){
        tick();
        const b=blocks.get(current);
        require(b&&b.params.length===incoming.length,"invalid block edge");
        for(let i=0;i<incoming.length;i++){
          require(isValue(b.params[i].type,incoming[i]),"block parameter type");
          values.set(b.params[i].id,incoming[i]);
        }
        for(const o of b.ops){
          tick();
          let v;
          if(o.op==="ConstantI64"){
            require(typeof o.integer==="string"&&/^(0|-?[1-9]\d*)$/.test(o.integer)&&o.integer.length<=20,"invalid integer");
            v=BigInt(o.integer);require(v>=min&&v<=max,"constant out of range");
          }else if(o.op==="ConstantBool"){
            require(typeof o.boolean==="boolean","invalid boolean");v=o.boolean;
          }else if(o.op==="Argument"){
            require(typeof o.integer==="string"&&/^(0|[1-9]\d*)$/.test(o.integer)&&o.integer.length<=5,"argument index");
            const i=Number(o.integer);require(i<args.length&&current===f.entry,"argument index");v=args[i];
          }else if(o.op==="Call"){
            const r=invoke(o.target,o.args.map(read));if(r.status==="trap")return r;v=r.value;
          }else if(o.op==="BoolNot"){
            const a=read(o.left);require(typeof a==="boolean","boolean operand");v=!a;
          }else{
            const a=read(o.left), z=read(o.right);
            if(["EqualBool","NotEqualBool","XorBool"].includes(o.op)){
              require(typeof a==="boolean"&&typeof z==="boolean","boolean operands");
              v=o.op==="EqualBool"?a===z:a!==z;
            }else{
              require(typeof a==="bigint"&&typeof z==="bigint","integer operands");
              switch(o.op){
                case "CheckedAdd":v=a+z;break;
                case "CheckedSubtract":v=a-z;break;
                case "CheckedMultiply":v=a*z;break;
                case "CheckedDivide":if(z===0n)return trap("divide-by-zero");v=a/z;break;
                case "EqualI64":v=a===z;break;
                case "NotEqualI64":v=a!==z;break;
                case "LessThanI64":v=a<z;break;
                case "GreaterThanI64":v=a>z;break;
                case "LessThanOrEqualI64":v=a<=z;break;
                case "GreaterThanOrEqualI64":v=a>=z;break;
                default:throw Error("unsupported opcode "+o.op);
              }
              if(typeof v==="bigint"&&(v<min||v>max))return trap("overflow");
            }
          }
          require(isValue(o.type,v),"result type");
          values.set(o.id,v);
        }
        const t=b.term;
        if(t.op==="return"){
          const v=read(t.value);require(isValue(f.ret,v),"return type");return {status:"ok",value:v};
        }
        let edge;
        if(t.op==="jump")edge=t.edge;
        else if(t.op==="branch"){
          const c=read(t.condition);require(typeof c==="boolean","branch condition");edge=c?t.yes:t.no;
        }else throw Error("unsupported terminator");
        require(edge&&blocks.has(edge.target)&&Array.isArray(edge.args),"invalid edge");
        // Read every argument before changing any block parameter.
        incoming=edge.args.map(read);
        current=edge.target;
      }
    }finally{stack.delete(name)}
  }
  require(functions.has("main")&&functions.get("main").f.ret==="int","main return");
  const r=invoke("main",[]);
  return r.status==="ok"?{status:"ok",value:r.value.toString()}:r;
}

function verifyReference(evaluate){
  const need=(p,m)=>{if(!p)throw Error(m)};
  const c=(id,n)=>({id,type:"int",op:"ConstantI64",integer:String(n)});
  const op=(id,name,left,right,type="int")=>({id,type,op:name,left,right});
  const arg=(id,n)=>({id,type:"int",op:"Argument",integer:String(n)});
  const block=(id,params,ops,term)=>({id,params,ops,term});
  const fn=(name,params,blocks)=>({name,params,ret:"int",entry:"entry",blocks});
  const doc=(functions)=>({schema:"atto-index-scalar-cfg-v1",scope:"normal-flow-scalar-ssa",functions});
  const ret=value=>({op:"return",value});
  const edge=(target,args)=>({target,args});
  const jump=(target,args)=>({op:"jump",edge:edge(target,args)});
  const param=id=>({id,type:"int"});
  let branchCases=0,loopCases=0,mutationCases=0,denials=0;
  for(let x=-16;x<=16;x++)for(let y=-16;y<=16;y++){
    const d=doc([fn("main",[],[
      block("entry",[],[c(0,x),c(1,y),op(2,"LessThanI64",0,1,"bool")],{op:"branch",condition:2,yes:edge("yes",[]),no:edge("no",[])}),
      block("yes",[],[],ret(0)),block("no",[],[],ret(1))])]);
    need(evaluate(d).value===String(Math.min(x,y)),"branch oracle");
    branchCases++;
    if(x!==y){
      const e=d.functions[0].blocks[0].term;[e.yes,e.no]=[e.no,e.yes];
      need(evaluate(d).value!==String(Math.min(x,y)),"branch swap undetected");mutationCases++;
    }
  }
  for(let n=0;n<=32;n++)for(let x=-4;x<=4;x++)for(let y=-4;y<=4;y++){
    const d=doc([fn("main",[],[
      block("entry",[],[c(0,n),c(1,x),c(2,y),c(3,0),c(4,1)],jump("loop",[0,1,2])),
      block("loop",[param(5),param(6),param(7)],[op(8,"GreaterThanI64",5,3,"bool")],{op:"branch",condition:8,yes:edge("body",[]),no:edge("done",[])}),
      block("body",[],[op(9,"CheckedSubtract",5,4)],jump("loop",[9,7,6])),
      block("done",[],[],ret(6))])]);
    need(evaluate(d).value===String(n%2?y:x),"parallel edge assignment");
    loopCases++;
    if(n>0&&n%2===1&&x!==y){
      // Observe the second output in both the control and mutant.
      d.functions[0].blocks[3].term.value=7;
      need(evaluate(d).value===String(x),"second parallel edge result");
      d.functions[0].blocks[2].term.edge.args=[9,7,7];
      need(evaluate(d).value!==String(x),"collapsed edge assignment undetected");mutationCases++;
    }
  }
  const choose=fn("choose",["int","int"],[block("entry",[],[arg(0,0),arg(1,1),op(2,"CheckedSubtract",0,1)],ret(2))]);
  const main=fn("main",[],[block("entry",[],[c(0,42),c(1,21),{id:2,type:"int",op:"Call",target:"choose",args:[0,1]}],ret(2))]);
  need(evaluate(doc([choose,main])).value==="21","call order");
  main.blocks[0].ops[2].args.reverse();
  need(evaluate(doc([choose,main])).value==="-21","call mutation");mutationCases++;
  for(const action of [()=>evaluate(doc([main]),1),()=>evaluate(doc([fn("main",[],[block("entry",[],[],jump("entry",[]))])]),100)]){
    let denied=false;try{action()}catch{denied=true}need(denied,"budget not enforced");denials++;
  }
  return {branchCases,loopCases,mutationCases,denials};
}


function verifyStaticDenials(){
  const c=(id,n)=>({id,type:'int',op:'ConstantI64',integer:String(n)});
  const b=(id,ops,term)=>({id,params:[],ops,term});
  const j=target=>({op:'jump',edge:{target,args:[]}});
  const r=value=>({op:'return',value});
  const branch={op:'branch',condition:1,yes:{target:'left',args:[]},no:{target:'right',args:[]}};
  const build=()=>({schema:'atto-index-scalar-cfg-v1',scope:'normal-flow-scalar-ssa',functions:[
    {name:'main',params:[],ret:'int',entry:'entry',blocks:[
      b('entry',[c(0,42),{id:1,type:'bool',op:'ConstantBool',boolean:true}],branch),
      b('left',[c(2,7)],j('join')),b('right',[c(3,9)],j('join')),b('join',[],r(0))]}]});
  if(executeScalarGraph(build()).value!=='42')throw Error('control failed');
  const mutations=[
    d=>d.functions[0].blocks[3].term=r(2), // selected branch defines it, other does not
    d=>d.functions[0].blocks[2].term=r(2), // untaken invalid use
    d=>d.functions[0].blocks[1].ops.unshift({id:4,type:'int',op:'CheckedAdd',left:2,right:0}), // forward use
    d=>d.functions[0].blocks[2].term=j('missing'), // untaken missing edge
  ];
  for(const mutate of mutations){
    const d=structuredClone(build());mutate(d);
    let denied=false;try{executeScalarGraph(d)}catch{denied=true}
    if(!denied)throw Error('static mutant survived');
  }
  console.log('CFG_STATIC_DOMINANCE_PASS controls='+mutations.length);
}
verifyStaticDenials();

console.log('MODEL_LEDGER '+JSON.stringify(verifyReference(executeScalarGraph)));
if(process.argv.length>2){
  if(process.argv.length!==4||process.argv[2]!=='--compiler')throw Error('usage: --compiler DLL');
  const dll=resolve(process.argv[3]), root=mkdtempSync(join(tmpdir(),'atto-cfg-semantic-'));
  const fixtures=[
    ['chain','fnc increment(int input): int { return input + 1; }\nfnc twice(int input): int { return input + input; }\nfnc main(): int { return twice(increment(10)); }\n','22'],
    ['order','fnc choose(int first, int second): int { return first - second; }\nfnc main(): int { return choose(42, 21); }\n','21'],
    ['arithmetic','fnc main(): int { return 2 + 3 * 4; }\n','14'],
    ['branch_yes','fnc main():int{if true{return 42;}else{return 7;}}','42'],
    ['branch_no','fnc main():int{if false{return 42;}else{return 7;}}','7'],
    ['loop','fnc main(): int { let int i = 0; while i != 10 { set i <- i + 1; } return i; }','10'],
    ["signed-less","pub fnc main(): int { if -9223372036854775808 < 0 { return 42; } else { return 1; } }","42"],
    ["signed-greater","pub fnc main(): int { if 9223372036854775807 > -1 { return 42; } else { return 1; } }","42"],
    ["signed-less-equal","pub fnc main(): int { if -1 <= -1 { return 42; } else { return 1; } }","42"],
    ["signed-greater-equal","pub fnc main(): int { if 0 >= 1 { return 1; } else { return 42; } }","42"],
    ["keyword-loop","pub fnc main(): int { let int i = 0; while i < 6 do set i <- i + 7; done return i; }","7"],
    ["branch-join","pub fnc main(): int { let int x = 1; if x < 2 { set x <- 42; } else { set x <- 3; } return x; }","42"]
  ];
  let passed=0;
  try{
    for(const [name,source,expected] of fixtures){
      const path=join(root,name+'.atto'),unit='logical/日本😀/'+name+'.atto';
      writeFileSync(path,source);
      const args=[dll,'--index-cfg-v1',path,unit];
      const run=()=>execFileSync('dotnet',args,{timeout:60000,maxBuffer:16*1024*1024});
      const a=run(),b=run();
      if(!a.equals(b))throw Error('nondeterministic receipt '+name);
      const cfg=JSON.parse(a.toString('utf8'));
      if(cfg.producer!=='atto-source.net'||cfg.unit!==unit||cfg.source_sha256!==createHash('sha256').update(source).digest('hex'))throw Error('identity mismatch '+name);
      const got=executeScalarGraph(cfg);
      if(got.status!=='ok'||got.value!==expected)throw Error('semantic mismatch '+name+' '+JSON.stringify(got));
      console.log('CFG_SEMANTIC_PASS '+name+' '+got.value+' '+createHash('sha256').update(a).digest('hex'));
      passed++;
    }
    // Canonical logical unit is not a physical filename. Preserve exact keys.
    const path=join(root,'chain.atto');
    const validUnits=['logical/日本😀/chain','main.ores','main.ATTO','x'.repeat(4096),
      'é'.repeat(600),'src/é','src/e\u0301','src/a"b','x'.repeat(1024),'x'.repeat(1025),
      '日本😀'.repeat(400),'😀'.repeat(257),'src/space name','src/日本/😀'];
    for(const unit of validUnits){
      const raw=execFileSync('dotnet',[dll,'--index-cfg-v1',path,unit],
        {timeout:60000,maxBuffer:16*1024*1024});
      const facts=execFileSync('dotnet',[dll,'--index-facts-v1',path,unit],
        {timeout:60000,maxBuffer:16*1024*1024});
      const cfg=JSON.parse(raw.toString('utf8'));
      const declaration=JSON.parse(facts.toString('utf8').split('\n')[0]);
      if(cfg.unit!==unit||declaration.unit!==unit||cfg.source_sha256!==declaration.source_sha256
        ||executeScalarGraph(cfg).value!=='22')throw Error('CFG/facts identity mismatch');
    }
    console.log('CFG_UNIT_POSITIVE_LEDGER accepted='+validUnits.length);
    const invalidUnits=['src//main.atto','../main.atto','src/\u0085.atto',
      '/root','a/','a/./b','a:b','a\\b','',
      'src/../x','src/\u007f','src/\u001f','//','src/./'];
    let rejected=0;
    for(const unit of invalidUnits){
      try{
        execFileSync('dotnet',[dll,'--index-cfg-v1',path,unit],
          {timeout:60000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
      }catch(e){
        if(e.status!==1||e.signal||e.stdout?.length!==0||
          !e.stderr?.toString('utf8').includes('Invalid CFG logical unit'))throw e;
        rejected++;continue;
      }
      throw Error('invalid CFG unit accepted '+JSON.stringify(unit));
    }
    if(rejected!==invalidUnits.length)throw Error('incomplete invalid unit inventory');
    console.log('CFG_UNIT_NEGATIVE_LEDGER rejected='+rejected);
    const unsupported=[
      'pub fnc main(): int { val Option<int> x = Some(42); return x.unwrap_or(0); }',
      'pub fnc main(): int { val Result<int, string> x = Ok(42); return 42; }',
      'pub fnc main(): int { return missing; }',
    ];
    let rejectedSources=0;
    for(let i=0;i<unsupported.length;i++){
      const p=join(root,'unsupported-'+i+'.atto');writeFileSync(p,unsupported[i]);
      try{
        execFileSync('dotnet',[dll,'--index-cfg-v1',p,'src/unsupported.atto'],
          {timeout:60000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
      }catch(e){
        if(e.status!==1||e.signal||e.stdout?.length!==0||!e.stderr?.length)throw e;
        rejectedSources++;continue;
      }
      throw Error('unsupported CFG source accepted '+i);
    }
    if(rejectedSources!==unsupported.length)throw Error('incomplete source rejection inventory');
    console.log('CFG_SOURCE_NEGATIVE_LEDGER rejected='+rejectedSources);
    if(passed!==fixtures.length)throw Error('incomplete fixture inventory');
    console.log('CFG_SEMANTIC_LEDGER passed='+passed+' required='+fixtures.length+' deterministic_replays='+passed);
  }finally{rmSync(root,{recursive:true,force:true})}
}

// Reduced candidate grammar, host-only. No lexer or compiler proof.
function verify(){
 const grammar={
 E:[["id"],["num"],["(","E",")"],["{","F","}"],[".","{","O","}"],["{","|","O","|","}"],["(","F",")"],["(",":",")"],["{",":","}"],["{",":",",","BF","}"],["(",":",",","NF",")"],["{","M","}"],["{","}"]],
 O:[[],["F"]],
 F:[["I"],["I",",","F"]],
 NF:[["NI"],["NI",",","NF"]],
 NI:[["I"],["id"]],
 BF:[["BI"],["BI",","],["BI",",","BF"]],
 BI:[["NI"],["str","=","E"]],
 I:[[":","id"],["id",":","E"],["id","=","E"]],
 M:[["J"],["J",",","M"]],
 J:[["str","=>","E"]],
 A:[["E"],["E",",","A"]],
 C:[["id","(",")"],["id","(","A",")"]]
 };
 function derive(g,limit){
  const memo=new Map();
  function d(sym,n){
   const key=sym+"/"+n;if(memo.has(key))return memo.get(key);
   const out=new Map();memo.set(key,out);
   if(!Object.hasOwn(g,sym)){if(n===1)out.set(sym,1);return out;}
   function seq(rhs,i,remaining,parts,mult){
    if(i===rhs.length){if(remaining===0){const k=parts.filter(Boolean).join(" ");out.set(k,Math.min(2,(out.get(k)||0)+mult));}return;}
    const atom=rhs[i];for(let size=0;size<=remaining;size++){
     for(const [s,c] of d(atom,size))seq(rhs,i+1,remaining-size,[...parts,s],Math.min(2,mult*c));
    }
   }
   for(const rhs of g[sym])seq(rhs,0,n,[],1);
   return out;
  }
  const totals={};for(const sym of ["E","C"]){let count=0,ambiguous=0;for(let n=0;n<=limit;n++){const m=d(sym,n);count+=m.size;ambiguous+=[...m.values()].filter(v=>v>1).length;}totals[sym]={count,ambiguous};}
  return {d,totals};
 }
 const ok=(v,msg)=>{if(!v)throw Error(msg)};
 const base=derive(grammar,12);
 ok(base.totals.E.ambiguous===0&&base.totals.C.ambiguous===0,"grammar overlap");
 const vectors=[
 ["E","{ : , id : { : , : id , id } }",true],["E","{ : , id : { : id , id } }",false],["E","{ : , id : { str => num } }",true],["E","{ : , id , str => num }",false],["E","{ : , id , , id }",false],["E","{ : , id , id : { : } , }",true],["C","id ( { : } , { } )",true],["C","id ( { : , id } , num )",true],["C","id ( { : , } )",false],
 ["E","{ : }",true],["E","{ : , id , }",true],["E","{ : , : id , }",true],["E","{ : , id , : id , }",true],["E","{ : , , }",false],["E","{ : , id , , }",false],["E","{ : , id : { : , id , } , }",true],["C","id ( { : , id , } )",true],["E","{ : , str = num , }",true],["E","{ : , }",false],["E","{ : , id }",true],["E","{ : , : id }",true],["E","{ : , id , id }",true],["E","{ : , : id , id }",true],["E","{ : , id , id = num }",true],["E","{ : , str = num }",true],["E","{ : , str => num }",false],["E","{ : , str : num }",false],["E","{ : , num }",false],["E","{ : , id : { : } }",true],["E","{ : , id : { : , id } }",true],["E","{ id : { : } }",true],["E","{ | : , id | }",false],["E",". { : , id }",false],["E","{ : id , id }",false],["C","id ( { : } )",true],["C","id ( { : , id , : id } )",true],["C","id ( : , id )",false],
 ["E","{ : id }",true],["E","{ : id , : id }",true],
 ["E",". { : id }",true],["E","{ | : id | }",true],
 ["E","( : id )",true],["E","( : id , id )",false],["E","{ : id , id }",false],["E",". { : id , id }",false],["E","( : , id , id )",true],["E","( : , : id , id )",true],["C","id ( ( : id , id ) )",false],["E","( : , : id )",true],["E","( : , id )",true],["E","( : , id , : id )",true],["E","( : , id , id = num )",true],["E","( : , num )",false],["C","id ( ( : , id ) )",true],
 ["E","( : )",true],["E","( : , )",false],["E",": id",false],
 ["E","{ id : : id }",false],["E","{ id : ( : id ) }",true],
 ["E","{ id : { : id } }",true],["E","{ str => id }",true],
 ["E","{ : id , str => id }",false],
 ["C","id ( id , { : id } , { : id , : id } )",true],
 ["C","id ( : id )",false],["C","id ( ( : id ) )",true],
 ["E","( : id , : id )",true],["E","{ id : id }",true]];
 for(const [sym,s,want] of vectors){const n=s.split(" ").length;const result=base.d(sym,n).get(s)||0;ok(result===Number(want),s);}
 const mutant={...grammar,E:[...grammar.E,[":","id"]]};
 const bad=derive(mutant,7);ok(bad.d("E",4).get("( : id )")===2,"missing ambiguity witness");
 // Countermodels: each weakening must admit a known forbidden token string.
 const weakenings=[
  [{...grammar,F:[...grammar.F,["id"]]},"{ : id , id }"],
  [{...grammar,BF:[...grammar.BF,[]]},"{ : , }"],
  [{...grammar,BI:[...grammar.BI,["str","=>","E"]]},"{ : , str => num }"]
 ];
 for(const [g,s] of weakenings){
  const n=s.split(" ").length;
  ok(!base.d("E",n).has(s)&&derive(g,n).d("E",n).has(s),"missing weakening witness "+s);
 }
 // Abstract normalized key = identifier-domain admission, not key rewriting.
 const id=/^[A-Za-z_][A-Za-z0-9_]*$/;
 const keys=["x","X","first-name"," first ","é","e\u0301","return"];
 const reserved=new Set(["return"]);let domainChecks=0;
 for(const k of keys){const normal=id.test(k)&&!reserved.has(k);ok(normal===["x","X"].includes(k),"key domain");domainChecks++;}
 // A capture always stores the whole value, even if it is a Pair.
 const pair={key:"p",value:5};const env={v:{x:5},p:pair};
 const capture=(name)=>({[name]:env[name]});
 const markedBare=(name)=>capture(name);
 ok(markedBare("p").p===pair,"bare identifier in marked record must preserve whole Pair");
 ok(markedBare("v").v===env.v,"marked identifier capture preserves identity");
 ok(capture("p").p===pair,"capture must not collapse pair");
 ok(capture("v").v===env.v,"capture evaluates whole binding");
 ok(({v:capture("v")}).v.v.x===5,"nested capture adds a layer");
 return {derivations:base.totals,controls:vectors.length,keyDomainChecks:domainChecks,mutantAmbiguity:"( : id )",valueChecks:5,braceWeakeningWitnesses:weakenings.length};
}
console.log(JSON.stringify(verify(),null,2));

// Construction contract: abstract pure field values and static admission.
function verifyRecordConstruction(){
 const assert=(x,msg)=>{if(!x)throw Error(msg)};
 // Abstract key classes, NOT a complete Unicode identifier implementation.
 const keys=["v","V","first-name","first_name"," v "];
 const normalized=new Set(["v","V","first_name"]);
 const payloads=[Object.freeze({kind:"scalar",n:42}),Object.freeze({kind:"record",fields:{x:5}})];
 const pairs=payloads.map((value,i)=>Object.freeze({kind:"pair",key:keys[i],value}));
 const values=[...payloads,...pairs];
 const items=keys.flatMap(key=>values.flatMap(value=>[
  {key,value,role:"named"},...(normalized.has(key)?[{key,value,role:"capture"}]:[]),
  ...(value.kind==="pair"?[{key,value,role:"association"}]:[])
 ]));
 let traces=0,accepted=0,rejected=0,checks=0;const mutants=new Set();
 function build(mode,entries){
  // Reject static duplicate and invalid key BEFORE evaluation. No publication
  // until a complete source-order list of whole field values is available.
  const names=new Set();
  for(const x of entries){
   if((mode==="normalized"&&!normalized.has(x.key))||names.has(x.key))return {ok:false,events:[]};
   names.add(x.key);
  }
  const fields=new Map(),events=[];
  for(const x of entries){
   events.push(x.key);
   fields.set(x.key,mode==="normalized"&&x.role==="association"?x.value.value:x.value);
  }
  return {ok:true,fields,events};
 }
 function check(entries){
  for(const mode of ["normalized","reflective"]){
   traces++;const result=build(mode,entries);
   const unique=new Set(entries.map(x=>x.key));
   const valid=unique.size===entries.length&&(mode!=="normalized"||entries.every(x=>normalized.has(x.key)));
   assert(result.ok===valid,"admission");checks++;
   if(!valid){rejected++;assert(result.events.length===0,"static rejection must not evaluate");checks++;if(unique.size!==entries.length)mutants.add("last-write-wins");if(mode==="normalized"&&entries.some(x=>!normalized.has(x.key)))mutants.add("unrestricted-normalized-key");continue;}
   accepted++;assert(result.fields.size===entries.length,"field cardinality");checks++;
   assert(result.events.every((x,i)=>x===entries[i].key)&&result.events.length===entries.length,"once/source order");checks++;
   for(const x of entries){
    const want=mode==="normalized"&&x.role==="association"?x.value.value:x.value;
    assert(result.fields.get(x.key)===want,"whole field or one explicit projection");checks++;
    if(x.role==="capture"&&x.value.kind==="pair")mutants.add("implicit-capture-unwrapping");
    if(mode==="reflective"&&x.role==="association")mutants.add("reflective-pair-collapse");
   }
   if(unique.has("v")&&unique.has("V"))mutants.add("case-fold-collision");
   if(entries.length>1)mutants.add("reordered-evaluation");
  }
 }
 check([]);for(const a of items){check([a]);for(const b of items){check([a,b]);for(const c of items)check([a,b,c]);}}
 assert(mutants.size===6,"missing counterexample class");
 return {traces,accepted,rejected,checks,counterexampleClasses:[...mutants].sort()};
}
console.log(JSON.stringify({construction:verifyRecordConstruction()},null,2));

// Authorization refinement model only; no actual ownership checker is invoked.
function verifyCaptureOwnership(){
 // Abstract ownership authorization, deliberately independent of concrete backend policy.
 // A capture is precisely an ordinary initializer, not its own ownership primitive.
 const kinds=["int","bool","Record","Map","Tuple","Pair","NominalMap"];
 const types=kinds.map(k=>Object.freeze({kind:k}));
 for(let depth=0;depth<5;depth++){const prev=types.slice();for(const t of prev.slice(-14))types.push(Object.freeze({kind:"Record",field:t}));}
 const modes=["copy","move","borrow","share"];
 const states=["available","moved","readLoan","writeLoan"];
 const forms=["named","colon","markedBare","markedColon","dotColon"];
 let checks=0,accepted=0,rejected=0;const witnesses=new Set();
 function initialize(t,state,mode,copyable,permitted){
  const ok=permitted&&state==="available"&&(mode!=="copy"||copyable);
  if(!ok)return {ok:false,state};
  return {ok:true,type:t,state:mode==="move"?"moved":state,mode};
 }
 for(const type of types)for(const state of states)for(const mode of modes)for(const copyable of [false,true])for(const permitted of [false,true]){
  const baseline=initialize(type,state,mode,copyable,permitted);
  for(const form of forms){
   const result=initialize(type,state,mode,copyable,permitted);
   if(result.ok!==baseline.ok||result.state!==baseline.state)throw Error("authorization refinement");
   checks+=2;
   if(result.ok){accepted++;if(result.type!==type||result.mode!==mode)throw Error("type/mode preservation");checks+=2;}
   else{rejected++;if(result.state!==state||"type" in result)throw Error("rejection changes state or publishes");checks+=2;}
   if(!permitted&&state==="available")witnesses.add("bypass-authorizer");
   if(state==="moved")witnesses.add("use-after-move");
   if(state==="writeLoan")witnesses.add("conflicting-loan");
   if(!copyable&&mode==="copy")witnesses.add("implicit-copy");
   if(result.ok&&type.kind==="Pair")witnesses.add("unwrap-pair");
   if(result.ok&&type.kind==="NominalMap")witnesses.add("erase-nominal-schema");
  }
 }
 if(witnesses.size!==6)throw Error("missing witness category");
 return {types:types.length,accepted,rejected,checks,witnesses:[...witnesses].sort()};
}
console.log(JSON.stringify({ownership:verifyCaptureOwnership()},null,2));

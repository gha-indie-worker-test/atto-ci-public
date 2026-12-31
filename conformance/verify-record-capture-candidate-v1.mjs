// Candidate model plus named argument pun amendment; not compiler execution.
// Run with node conformance/verify-record-capture-candidate-v1.mjs.
// Abstract tokens, bounded derivation enumeration, independent span recognizer,
// finite shape and evaluation-trace model. No production lexer or ownership proof.
function verifyCaptureModel() {
  const G={
    E:[["id"],["num"],["(","E",")"],["C"],["R"],["N"],["M"]],
    C:[["(",":","id",")"]],
    R:[[".","{","}"],[".","{","Fields","}"],["{","Fields","}"]],
    N:[["(",":",")"],["(",":",",","NFields",")"]],
    M:[["{","}"],["{","Entries","}"]],
    Fields:[["F"],["F",",","Fields"]],
    F:[[":","id"],["id",":","E"],["str","=","E"]],
    NFields:[["NF"],["NF",",","NFields"]],
    NF:[["id"],[":","id"],["id",":","E"]],
    Entries:[["Entry"],["Entry",",","Entries"]],
    Entry:[["E","->","E"],["E","=>","E"]],
    Call:[["id","(",")"],["id","(","Args",")"]],
    Arg:[["E"],[":","id"],["id",":","E"],["id","=","E"]],
    Args:[["Arg"],["Arg",",","Args"]]
  };
  function enumerate(g,start,max) {
    const memo=new Map(), active=new Set();
    function deriv(s,n){
      if(n<1)return new Map();
      if(!Object.hasOwn(g,s))return n===1?new Map([[s,1]]):new Map();
      const k=s+":"+n;if(memo.has(k))return memo.get(k);
      if(active.has(k))throw Error("unit cycle "+k);active.add(k);
      const m=new Map();
      for(const rule of g[s]){
        function combine(i,left,parts,ways){
          if(i===rule.length){if(left===0){const text=parts.join(" ");m.set(text,Math.min(2,(m.get(text)||0)+ways));}return;}
          for(let k=1;k<=left-(rule.length-i-1);k++){
            for(const [word,count] of deriv(rule[i],k))combine(i+1,left-k,[...parts,word],Math.min(2,count*ways));
          }
        }
        combine(0,n,[],1);
      }
      active.delete(k);memo.set(k,m);return m;
    }
    let total=0,ambiguous=0;for(let n=1;n<=max;n++)for(const c of deriv(start,n).values()){total++;if(c>1)ambiguous++;}
    return {total,ambiguous};
  }
  // Independent span-based recognizer, including longer targeted examples.
  function count(g,start,source) {
    const tokens=source.split(" "),memo=new Map();
    function derive(sym,a,b){
      if(b<=a)return 0;
      if(!Object.hasOwn(g,sym))return b===a+1&&tokens[a]===sym?1:0;
      const key=sym+":"+a+":"+b;if(memo.has(key))return memo.get(key);
      let sum=0;
      for(const r of g[sym]){
        function visit(i,p){
          if(i===r.length)return p===b?1:0;
          let ways=0;
          for(let end=p+1;end<=b-(r.length-i-1);end++){
            const left=derive(r[i],p,end);
            if(left)ways=Math.min(2,ways+left*visit(i+1,end));
          }
          return ways;
        }
        sum=Math.min(2,sum+visit(0,a));
      }
      memo.set(key,sum);return sum;
    }
    return derive(start,0,tokens.length);
  }
  const tests=[
    ["E","{ : id }",1],["E","{ : id , : id }",1],
    ["E","( : id )",1],["C","( : id )",1],["N","( : id )",0],
    ["E","( : , id )",1],["N","( : , id )",1],["C","( : , id )",0],
    ["E","( : )",1],["E","( : , )",0],
    ["E",". { }",1],["E","{ }",1],
    ["E","{ id : id }",1],["E","{ id : { id : num } }",1],
    ["E","{ id : : id }",0],["E","{ id : ( : id ) }",1],
    ["E","{ id : { : id } }",1],["E","{ id : ( : , id ) }",1],
    ["E","{ id : . { id : num } }",1],
    ["E",". { str = num }",1],["E","( : , str = num )",0],
    ["M","{ : id }",0],["M","{ : id , : id }",0],
    ["R","{ id -> num }",0],["M","{ id -> num , id => num }",1],
    ["E","{ : id , id => num }",0],
    ["Call","id ( id , { : id } , { : id , : id } )",1],
    ["Call","id ( ( : id ) )",1],["Call","id ( : id )",1],["Call","id ( : id , id : num )",1],["Call","id ( : id , id = num )",1],["Call","id ( : num )",0],["Call","id ( : id -> num )",0],["E",": id",0],
    ["Call","id ( ( : , id ) )",1]
  ];
  for(const [s,t,want] of tests){const got=count(G,s,t);if(got!==want)throw Error(`${s}: ${t}: ${got} != ${want}`);}
  const naive={...G,N:[...G.N,["(",":","id",")"]]};
  if(count(naive,"E","( : id )")!==2)throw Error("negative-control collision missing");
  const grammar=enumerate(G,"E",10);
  const calls=enumerate(G,"Call",10);
  if(grammar.ambiguous||calls.ambiguous)throw Error("ambiguous revised grammar");
  // Name validity is abstracted from the production lexer, not a new Unicode policy.
  const keys=[["v",true],["V",true],["r",true],["first name",false],["Content-Type",false],["v ",false],["é",true],["e\u0301",true]];
  const env=new Map([["v",42],["V",7],["r",9]]);
  const items=keys.map(([key,valid])=>({key,valid,capture:false}));
  items.push(...["v","V","r","missing"].map(key=>({key,valid:true,capture:true})));
  function reference(fields,normalized) {
    if(fields.some(f=>normalized&&!f.valid||f.capture&&!env.has(f.key)))return null;
    const sorted=fields.map(f=>f.key).sort();
    if(sorted.some((key,i)=>i>0&&key===sorted[i-1]))return null;
    return fields.map((f,i)=>[f.key,f.capture?env.get(f.key):i]);
  }
  function lower(fields,normalized) {
    const seen=new Set();
    for(const f of fields){if(seen.has(f.key)||normalized&&!f.valid||f.capture&&!env.has(f.key))return {values:null,trace:[]};seen.add(f.key);}
    const values=new Map(),trace=[];
    for(const [i,f] of fields.entries()){trace.push(i);values.set(f.key,f.capture?env.get(f.key):i);}
    return {values:[...values],trace};
  }
  let cases=0,accepted=0,rejected=0,conversions=0;
  function check(fields){
    for(const normalized of [false,true]){
      const expected=reference(fields,normalized),actual=lower(fields,normalized);
      if(JSON.stringify(actual.values)!==JSON.stringify(expected))throw Error("semantic mismatch");
      if(expected===null){rejected++;if(actual.trace.length)throw Error("invalid shape evaluated");}
      else{accepted++;if(actual.trace.join(",")!==fields.map((_,i)=>i).join(","))throw Error("order/count violation");}
      cases++;
    }
    const general=lower(fields,false),normal=lower(fields,true);
    if(general.values!==null){
      conversions++;
      if(fields.every(f=>f.valid)!==(normal.values!==null))throw Error("normalization guard mismatch");
      if(normal.values!==null&&JSON.stringify(general.values)!==JSON.stringify(normal.values))throw Error("conversion lost identity");
    }
  }
  function explore(xs,n){check(xs);if(n)for(const item of items)explore([...xs,item],n-1);}
  explore([],3);
  return {bound:10,expressionStrings:grammar.total,callStrings:calls.total,ambiguousExpressions:grammar.ambiguous,ambiguousCalls:calls.ambiguous,explicitWitnesses:tests.length,negativeControlDerivations:2,semanticCases:cases,accepted,rejected,conversionChecks:conversions};
}
console.log(JSON.stringify(verifyCaptureModel(),null,2));

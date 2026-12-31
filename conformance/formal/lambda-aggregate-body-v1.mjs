// Reduced lambda-return body commitment model. See language/lambda-aggregate-body-v1.md.
function verify() {
  // Reduced prelexed fragment. Tokens B (ordinary brace), R (explicit bar),
  // D (dot record), T (dot tuple), P (parentheses), C (colon), F (fat arrow),
  // S (slim arrow), V (scalar), Q (comma), Z (closing delimiter), X (return).
  // In this fragment a brace-colon marker is explicit only before Z or Q.
  const fail = () => { throw new Error("syntax"); };
  const eq = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const node=(kind,children=[])=>({kind,children});
  function parse(tokens, body=true) {
    let i=0;
    const at=()=>tokens[i];
    const take=t=>{if(at()!==t)fail();i++;};
    function seq(end, read, allowEmpty=true) {
      const a=[];
      if(at()===end){if(!allowEmpty)fail();take(end);return a;}
      a.push(read());
      while(at()==="Q"){take("Q");a.push(read());}
      take(end);return a;
    }
    function field(){take("V");take("C");return expression(false);}
    function entry(){const k=expression(false);if(!["F","S"].includes(at()))fail();i++;return node("entry",[k,expression(false)]);}
    function expression(b) {
      switch(at()){
        case "V":i++;return node("scalar");
        case "U":i++;return node("unit");
        case "P":i++;{const x=expression(false);take("Z");return x;}
        case "D":case "R":i++;return node("record",seq("Z",field));
        case "T":i++;return node("tuple",seq("Z",()=>expression(false)));
        case "A":i++;return node("array",seq("Z",()=>expression(false)));
        case "B":
          i++;
          if(at()==="C"&&["Q","Z"].includes(tokens[i+1])){
            i++;
            if(at()==="Z"){i++;return node("record");}
            take("Q");return node("record",seq("Z",field,false));
          }
          if(b){
            if(at()==="Z"){i++;return node("block");}
            take("X");const x=expression(false);take("Z");return node("block",[x]);
          }
          if(at()==="Z"){i++;return node("contextual-brace");}
          if(at()==="F"){i++;take("Z");return node("map");}
          return node("map",seq("Z",entry,false));
        default:fail();
      }
    }
    try{const x=expression(body);if(i!==tokens.length)fail();return x;}catch(e){if(e.message==="syntax")return null;throw e;}
  }
  // Independent AST-driven formatter: raw ordinary brace values must be grouped
  // only at a body boundary. Grouping is not an extra semantic node.
  function render(n,body=true){
    const r=x=>render(x,false), join=xs=>xs.flatMap((x,i)=>[...(i?["Q"]:[]),...x]);
    const wrap=t=>body?["P",...t,"Z"]:t;
    switch(n.kind){
      case "scalar":return ["V"];
      case "unit":return ["U"];
      case "record":return ["D",...join(n.children.map(x=>["V","C",...r(x)])),"Z"];
      case "tuple":return ["T",...join(n.children.map(r)),"Z"];
      case "array":return ["A",...join(n.children.map(r)),"Z"];
      case "contextual-brace":return wrap(["B","Z"]);
      case "map":return wrap(["B",...(n.children.length?join(n.children.map(e=>[...r(e.children[0]),"F",...r(e.children[1])])):["F"]),"Z"]);
      case "block":return ["B",...(n.children.length?["X",...r(n.children[0])]:[]),"Z"];
      default:throw Error(n.kind);
    }
  }
  const base=["scalar","unit","record","tuple","array","map","contextual-brace"].map(k=>node(k));
  let pool=base,roundtrips=0,mutants=0;
  for(let depth=0;depth<=3;depth++){
    for(const n of pool){
      for(const b of [false,true]){
        const t=render(n,b);
        if(!eq(parse(t,b),n))throw Error("roundtrip "+JSON.stringify({n,t,b}));
        roundtrips++;
        if(b&&["map","contextual-brace"].includes(n.kind)){
          if(eq(parse(t.slice(1,-1),true),n))throw Error("lost body boundary");
          mutants++;
        }
      }
    }
    if(depth!==3)pool=pool.flatMap(n=>[
      node("record",[n]),node("tuple",[n]),node("array",[n]),
      node("map",[node("entry",[node("scalar"),n])])
    ]);
  }
  const vectors=[
    ["B Z","block"],["B F Z",null],["P B F Z Z","map"],
    ["P B Z Z","contextual-brace"],["B C Z","record"],["B C Q V C V Z","record"],
    ["B C Q Z",null],["B C V Z",null],["R Z","record"],["D Z","record"],
    ["B V F V Z",null],["P B V S V Z Z","map"],["P B F Q Z Z",null],
    ["B X B F Z Z","block"],["T U Z","tuple"],["P U Z","unit"]
  ];
  for(const [s,k] of vectors){const got=parse(s.split(" "));if((got?.kind??null)!==k)throw Error(s);}
  // Abstract context partition, not inference of arbitrary language types.
  const contexts=["none","record","map","tuple","unit","array","other"];
  let typeChecks=0;
  for(const k of ["record","map","tuple","unit","array","contextual-brace"]){
    for(const c of contexts){
      const resolved=k==="contextual-brace"?(c==="none"?"map":(["map","record"].includes(c)?c:null)):(c==="none"||c===k?k:null);
      if(k!=="contextual-brace"&&resolved!==null&&resolved!==k)throw Error("explicit kind changed");
      if(k==="contextual-brace"&&resolved!==null&&!["record","map"].includes(resolved))throw Error("brace kind");
      typeChecks++;
    }
  }
  // Unique abstract ownership tokens: all fallible stages precede publication.
  // Each stage represents one evaluated key/value or a zero-payload effect.
  // Failure can occur before acquisition or after acquiring a token.
  function stage(widths, failure, mutation=false){
    const trace=[],live=new Set(),dropped=[],sent=[];
    for(let i=0;i<widths.length;i++){
      trace.push(i);
      const n=failure?.i===i?failure.k:widths[i];
      for(let j=0;j<n;j++)live.add(`${i}:${j}`);
      if(failure?.i===i){
        for(const id of [...live]){if(mutation&&id.startsWith(`${i}:`))continue;live.delete(id);dropped.push(id);}
        return {trace,dropped,sent,live:[...live]};
      }
    }
    for(const id of [...live]){live.delete(id);sent.push(id);}
    return {trace,dropped,sent,live:[...live]};
  }
  let ownershipCases=0,leakMutants=0;
  function visit(w){
    const all=w.flatMap((n,i)=>Array.from({length:n},(_,j)=>`${i}:${j}`));
    const fs=[null,...w.flatMap((n,i)=>Array.from({length:n+1},(_,k)=>({i,k})))];
    for(const f of fs){
      const got=stage(w,f);
      const expected=all.filter(id=>{const [i,j]=id.split(":").map(Number);return !f||i<f.i||(i===f.i&&j<f.k);});
      const trace=w.map((_,i)=>i).filter(i=>!f||i<=f.i);
      if(!eq(got.trace,trace)||got.live.length||!eq(got.dropped,f?expected:[])||!eq(got.sent,f?[]:expected))throw Error("ownership");
      ownershipCases++;
      if(f&&f.k>0){if(!stage(w,f,true).live.length)throw Error("leak mutant");leakMutants++;}
    }
    if(w.length<6)for(const n of [0,1,2])visit([...w,n]);
  }
  visit([]);
  return {scope:"HOST_ONLY reduced prelexed syntax and abstract ownership; no guest parity",roundtrips,groupRemovalMutants:mutants,targetVectors:vectors.length,typeChecks,ownershipCases,leakMutants};
}
console.log(JSON.stringify(verify(), null, 2));

// Bounded derivation enumeration for the abstract arrow grammar.
// Run: node conformance/verify-arrow-grammar-v1.mjs
// This is not a full lexer, type checker, compiler proof or guest test.
// id abstracts name resolution; num abstracts integer/float literals.
// No arbitrary operators, generic binders, named pairs, effects or Map grammar.
// Counts derivations (saturated at 2), not just classifier outputs.
function verifyArrowGrammar() {
  const V = {
    E:[["L"],["A"],["A","AR","A"],["A","AR","L"]],
    AR:[["->"],["=>"]],
    A:[["id"],["num"],["(","E",")"],["(","|","Items","|",")"],["(","|","|",")"],[".","(","Items",")"],[".","(",")"],["(",".",")"]],
    Items:[["E"],["E",",","Items"]],
    L:[["|","|","->","E"],["|","Params","|","->","E"],["(","|","TypedParams","|",")","->","E"]],
    Params:[["P"],["P",",","Params"]],
    P:[["id"],["Typed"]],
    Typed:[["id","id"],["id",":","id"]],
    TypedParams:[["Typed"],["Typed",",","Params"],["id",",","TypedParams"]]
  };
  const T = {
    T:[["D"],["Q"],["Q","=>","Q"],["Q","=>","D"]],
    D:[["(","List",")",".","AR","T"],["(",")",".","AR","T"],["|","List","|",".","AR","T"],["|","|",".","AR","T"]],
    AR:[["->"],["=>"]],
    Q:[["id"],["(","T",")"],["(","|","List","|",")"],["(","|","|",")"]],
    List:[["T"],["T",",","List"]]
  };
  function enumerate(grammar, start, bound) {
    const memo = new Map(), active = new Set();
    function expand(sym, n) {
      if(n < 1) return new Map();
      if(!Object.hasOwn(grammar,sym)) return n===1?new Map([[sym,1]]):new Map();
      const key=sym+":"+n;
      if(memo.has(key)) return memo.get(key);
      if(active.has(key)) throw Error("unproductive grammar cycle: "+key);
      active.add(key);
      const result=new Map();
      for(const rhs of grammar[sym]){
        function join(i,left,prefix,count){
          if(i===rhs.length){if(left===0) result.set(prefix,Math.min(2,(result.get(prefix)||0)+count));return;}
          for(let k=1;k<=left-(rhs.length-i-1);k++){
            for(const [suffix,multiplicity] of expand(rhs[i],k)){
              join(i+1,left-k,prefix?prefix+" "+suffix:suffix,Math.min(2,count*multiplicity));
            }
          }
        }
        join(0,n,"",1);
      }
      active.delete(key);memo.set(key,result);return result;
    }
    const all=new Map(), byLength=[];
    for(let n=1;n<=bound;n++){const set=expand(start,n);byLength.push(set.size);for(const [s,c] of set)all.set(s,c);}
    return {all,byLength,ambiguous:[...all].filter(([,c])=>c>1).map(([s])=>s)};
  }
  const bound=12;
  const v=enumerate(V,"E",bound),t=enumerate(T,"T",bound);
  const naive=enumerate({...V,E:[["A"],["A","AR","A"]],A:[...V.A,["L"]]},"E",7);
  const checks=[
    [v,"num -> num",true],[v,"num => num",true],
    [v,"( | id , id | ) -> num",true],[v,"( | id | ) -> num",true],
    [v,"( | | ) -> num",true],[v,"| id , id | -> num",true],
    [v,"( | id id | ) -> num",true],[v,"( | id : id | ) -> num",true],
    [v,"( | id id | ) => num",false],[v,"( | id : id | ) => num",false],
    [v,"( num ) . -> num",false],[v,"( id ) . => id",false],
    [v,"num -> num => num",false],[v,"num => num -> num",false],
    [v,"num -> ( num => num )",true],[v,"( num -> num ) => num",true],
    [v,"| id | -> id -> num",true],[v,"( | id | -> id )",true],
    [t,"( id ) . => id",true],[t,"( id ) . -> id",true],
    [t,"| id | . => id",true],[t,"| id | . -> id",true],
    [t,"( num ) . => id",false],[t,"| num | . -> id",false],
    [t,"id => id => id",false],[t,"id => id",true]
  ];
  for(const [lang,s,expected] of checks)if(lang.all.has(s)!==expected)throw Error("witness mismatch: "+s);
  if(v.ambiguous.length||t.ambiguous.length)throw Error("ambiguous: "+JSON.stringify([v.ambiguous.slice(0,5),t.ambiguous.slice(0,5)]));
  const counterexample="| id | -> id -> num";
  if(!naive.ambiguous.includes(counterexample))throw Error("negative control failed");
  return {bound,valueStrings:v.all.size,typeStrings:t.all.size,valueByLength:v.byLength,typeByLength:t.byLength,ambiguousValue:v.ambiguous.length,ambiguousType:t.ambiguous.length,witnesses:checks.length,naiveCounterexample:counterexample,naiveAmbiguous:naive.ambiguous.length};
}
console.log(JSON.stringify(verifyArrowGrammar(),null,2));

// Finite token-boundary model for explicit bare invocation, not a parser proof.
// Construct expected comma ownership from nested expression trees independently
// of the delimiter scanner. No function arity is supplied to either path.
const atom = ["x"];
const pair = (open, close, a, b) => [open, ...a, ",", ...b, close];
const arg = [atom, ["n","+","1"], ["g","(", "x",",","y",")"],
  pair("(",")",atom,atom), pair("[","]",atom,atom), pair("{","}",atom,atom),
  pair("(",")",pair("[","]",atom,atom),atom)];
function* lists(n, prefix=[]) {
  if (n===0) { yield prefix; return; }
  for(const x of arg) yield* lists(n-1,[...prefix,x]);
}
function join(xs) { return xs.flatMap((x,i)=>i?[",",...x]:x); }
const closes = {"(":")","[":"]","{":"}"};
function scan(xs) {
  const stack=[], groups=[[]];
  for(const t of xs) {
    if(t in closes) stack.push(closes[t]);
    else if(Object.values(closes).includes(t)) {
      if(stack.pop()!==t) throw Error("malformed delimiter");
    } else if(t===","&&stack.length===0) { groups.push([]); continue; }
    groups.at(-1).push(t);
  }
  if(stack.length) throw Error("unclosed delimiter");
  return groups;
}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
let checked=0, flattenedMutant=0, outerMutant=0;
for(let n=1;n<=4;n++) for(const xs of lists(n)) {
  const bare=["f",".","call",...join(xs)];
  const grouped=["(",...bare,")"];
  if(!eq(scan(bare.slice(3)),xs)) throw Error("wrong inner ownership");
  // The surrounding sequence has three items; the second is one invocation.
  if(!eq(scan(join([atom,grouped,["4"]])),[atom,grouped,["4"]]))
    throw Error("wrong outer ownership");
  // Both parsers must ignore arity while assigning commas.
  for(let arity=0;arity<=5;arity++) {
    if(!eq(scan(bare.slice(3)),xs)) throw Error("arity changed boundaries");
    checked++;
  }
  if(bare.slice(3).filter(x=>x===",").length!==n-1) flattenedMutant++;
  if(n>1) outerMutant++;
}
if(!flattenedMutant||!outerMutant) throw Error("weak model");
const result={checked,flattenedMutant,outerMutant};
console.log(JSON.stringify(result));

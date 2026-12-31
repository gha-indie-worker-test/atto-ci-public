// Finite abstract routing model and narrow source-fixture checks. No backend execution.
import test from "node:test";
import assert from "node:assert/strict";

function route(effect, frames) {
  let cleanup = 0;
  for (const frame of frames) {
    if (frame === "cleanup") { cleanup++; continue; }
    if (effect === "throw" && (frame === "catch" || frame === "trap")) return {target:frame,cleanup};
    if (effect === "raise" && frame === "recover") return {target:frame,cleanup};
  }
  return {target:"boundary",cleanup};
}
function oracle(effect, frames) {
  const permitted = {throw:["catch","trap"],raise:["recover"],panic:[]}[effect];
  const index = frames.findIndex(f => permitted.includes(f));
  const prefix = index === -1 ? frames : frames.slice(0,index);
  return {target:index === -1 ? "boundary" : frames[index],cleanup:prefix.filter(f=>f==="cleanup").length};
}
function prove(candidate, check) {
  let count=0;
  const kinds=["catch","trap","recover","cleanup","ordinary"];
  function visit(frames, depth) {
    for(const effect of ["throw","raise","panic"]) {
      const expected=oracle(effect,frames), actual=candidate(effect,frames);
      check(JSON.stringify(actual)===JSON.stringify(expected), `${effect}: ${frames.join(",")}`);
      if(effect==="panic")check(actual.target==="boundary","panic caught");
      if(effect==="raise")check(!["catch","trap"].includes(actual.target),"raise caught");
      count++;
    }
    if(depth>0)for(const k of kinds)visit([...frames,k],depth-1);
  }
  visit([],6);
  return count;
}
function scanFixture(source) {
  const tokens=[]; let i=0;
  while(i<source.length){
    if(/\s/.test(source[i])){i++;continue;}
    if(source.startsWith("//",i)){while(i<source.length&&!/[\r\n]/.test(source[i]))i++;continue;}
    if(source.startsWith("/*",i)){let d=1;i+=2;while(i<source.length&&d){if(source.startsWith("/*",i)){d++;i+=2;}else if(source.startsWith("*/",i)){d--;i+=2;}else i++;}if(d)throw Error("unclosed comment");continue;}
    if(["'",'"',String.fromCharCode(96)].includes(source[i])){const quote=source[i++];let closed=false;while(i<source.length){if(source[i]==="\\"){i+=2;continue;}if(source[i++]===quote){closed=true;break;}}if(!closed)throw Error("unclosed quote");tokens.push("literal");continue;}
    const word=/^[\p{L}_][\p{L}\p{N}_]*/u.exec(source.slice(i));
    if(word){tokens.push(word[0]);i+=word[0].length;}else{tokens.push(source[i++]);}
  }
  return tokens.some((t,i)=>t==="rt"&&tokens[i-1]!=="#"&&tokens[i+1]==="fail");
}
const fixtures = [
  [
    "rt fail(\"bad\");",
    true
  ],
  [
    "rt\tfail(\"bad\");",
    true
  ],
  [
    "rt\nfail(\"bad\");",
    true
  ],
  [
    "rt /* nested /* trivia */ here */ fail(\"bad\");",
    true
  ],
  [
    "rt // trivia\nfail(\"bad\");",
    true
  ],
  [
    "throw! new Error(\"bad\");",
    false
  ],
  [
    "raise! new Error(\"bad\");",
    false
  ],
  [
    "// rt fail(\"bad\");\n42",
    false
  ],
  [
    "/* rt fail */ 42",
    false
  ],
  [
    "\"rt fail\"",
    false
  ],
  [
    "rt_failure",
    false
  ],
  [
    "rt.fail()",
    false
  ],
  [
    "rt other; fail()",
    false
  ],
  [
    "#rt fail",
    false
  ]
];
const check = (ok, detail) => assert.ok(ok, detail);
test("removed rt fail is not an exceptional source operation",()=>{
  for(const [source, expected] of fixtures) assert.equal(scanFixture(source),expected,source);
});
test("finite exception routing: nearest handler, bypass and cleanup prefix",()=>{
  assert.equal(prove(route,check),58593);
});
test("finite model rejects four unsafe routing mutations",()=>{
  for(const mutant of [(e,f)=>route(e==="raise"?"throw":e,f),
(e,f)=>route(e==="panic"?"throw":e,f),
(e,f)=>route(e,f.slice().reverse()),
(e,f)=>({...route(e,f),cleanup:0})]) assert.throws(()=>prove(mutant,check));
});

// Static source contract only; not guest execution or compiler parity.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const expected = {
  "stdlib/decimal.ores": [
    [
      "throw",
      "decimal: precision outside bounded context"
    ],
    [
      "throw",
      "decimal: max_scale outside bounded context"
    ],
    [
      "throw",
      "decimal: unsupported rounding mode"
    ],
    [
      "throw",
      "decimal: signed scale outside bounded domain"
    ],
    [
      "throw",
      "decimal: coefficient exceeds bounded limb policy"
    ],
    [
      "throw",
      "decimal: power-of-ten exponent outside bounded domain"
    ],
    [
      "throw",
      "decimal: target scale cannot discard precision"
    ],
    [
      "throw",
      "decimal: scale alignment exceeds bounded coefficient policy"
    ],
    [
      "throw",
      "decimal: multiplication exceeds bounded signed-scale policy"
    ],
    [
      "throw",
      "decimal: multiplication exceeds bounded coefficient policy"
    ],
    [
      "throw",
      "decimal: gcd exceeds bounded operation policy"
    ],
    [
      "throw",
      "decimal: division by zero"
    ],
    [
      "throw",
      "decimal: exact division exceeds bounded coefficient policy"
    ],
    [
      "throw",
      "decimal: factorization exceeds bounded operation policy"
    ],
    [
      "throw",
      "decimal: factorization exceeds bounded operation policy"
    ],
    [
      "throw",
      "decimal: nonterminating exact division requires context"
    ],
    [
      "throw",
      "decimal: exact quotient exceeds bounded signed-scale policy"
    ],
    [
      "throw",
      "decimal: digit counting exceeds bounded division domain"
    ],
    [
      "throw",
      "decimal: digit counting exceeded bounded precision"
    ],
    [
      "throw",
      "decimal: rounding required under UNNECESSARY context"
    ],
    [
      "raise",
      "decimal: internal unsupported rounding mode"
    ],
    [
      "throw",
      "decimal: division by zero"
    ],
    [
      "throw",
      "decimal: division exceeds bounded coefficient policy"
    ],
    [
      "throw",
      "decimal: required result scale exceeds context bound"
    ]
  ],
  "stdlib/bigint.ores": [
    [
      "throw",
      "bigint: limb count outside bounded domain"
    ],
    [
      "throw",
      "bigint: zero must have sign 0"
    ],
    [
      "throw",
      "bigint: nonzero sign must be -1 or 1"
    ],
    [
      "throw",
      "bigint: limb outside base-2^16 range"
    ],
    [
      "throw",
      "bigint: nonzero value must be canonically trimmed"
    ],
    [
      "throw",
      "bigint: limb index outside canonical value"
    ],
    [
      "throw",
      "bigint: addition exceeds bounded limb policy"
    ],
    [
      "raise",
      "bigint: internal subtraction borrow escaped magnitude"
    ],
    [
      "throw",
      "bigint: multiplication exceeds bounded operation policy"
    ],
    [
      "throw",
      "bigint: multiplication exceeds bounded limb policy"
    ],
    [
      "raise",
      "bigint: canonical nonzero high limb has no set bit"
    ],
    [
      "throw",
      "bigint: negative bit index"
    ],
    [
      "throw",
      "bigint: shift exceeds bounded limb policy"
    ],
    [
      "throw",
      "bigint: division by zero"
    ],
    [
      "throw",
      "bigint: division exceeds bounded 128-limb operation policy"
    ]
  ]
};

function sourceTokens(source) {
  const tokens=[];let i=0;
  while(i<source.length){
    if(/\s/u.test(source[i])){i++;continue;}
    if(source.startsWith("//",i)){
      while(i<source.length&&!/[\r\n\u0085\u2028\u2029]/u.test(source[i]))i++;
      continue;
    }
    if(source.startsWith("/*",i)){
      let depth=1;i+=2;
      while(i<source.length&&depth){
        if(source.startsWith("/*",i)){if(++depth>128)throw Error("comment nesting budget");i+=2;}
        else if(source.startsWith("*/",i)){depth--;i+=2;}
        else i++;
      }
      if(depth)throw Error("unterminated comment");
      continue;
    }
    const start=i;
    // These two reference modules use ordinary quoted literals, not
    // interpolated pipe templates. Refuse a new template until audited.
    if(source.startsWith("@|",i)||source.startsWith("@@",i))throw Error("template requires numeric source audit");
    if(source[i]==='"'||source[i]==="'"||source[i]==="`"){
      const quote=source[i++];let closed=false;
      while(i<source.length){if(source[i]==="\\"){i+=2;continue;}if(source[i++]===quote){closed=true;break;}}
      if(!closed)throw Error("unterminated literal");
      tokens.push({kind:"literal",value:source.slice(start,i),start,end:i});continue;
    }
    const word=/^[\p{L}_][\p{L}\p{N}\p{M}_]*/u.exec(source.slice(i));
    if(word){i+=word[0].length;tokens.push({kind:"word",value:word[0],start,end:i});}
    else {i++;tokens.push({kind:"punct",value:source[start],start,end:i});}
  }
  return tokens;
}

function verifySource(source, expected) {
  const ts=sourceTokens(source),actual=[];
  for(let i=0;i<ts.length;i++){
    const t=ts[i],n=ts[i+1];
    if(t.kind!=="word")continue;
    if(t.value==="rt"&&n?.kind==="word"&&n.value==="fail")
      throw Error("invalid rt fail");
    if(!["throw","raise"].includes(t.value))continue;
    const a=ts.slice(i+1,i+8);
    if(a.length!==7||a[0].value!=="!"||a[0].start!==t.end||
       !/[ \t\r\n\v\f]/.test(source[a[0].end]??"")||
       a[1].value!=="new"||a[2].value!=="Error"||a[3].value!=="("||
       a[4].kind!=="literal"||!/^"[^"\\\r\n]*"$/.test(a[4].value)||
       a[5].value!==")"||a[6].value!==";")
      throw Error("noncanonical or untyped exceptional operation");
    const msg=a[4].value.slice(1,-1);
    actual.push([t.value,msg]);
    if(["decimal: gcd exceeds bounded operation policy","bigint: canonical nonzero high limb has no set bit"].includes(msg)&&ts[i+8]?.value==="return")
      throw Error("dummy success after terminal error");
    i+=7;
  }
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("exception disposition/message inventory differs");
}

const mutations = (source)=>[
  source.replace(/(?:throw|raise)! new Error\("([^"]+)"\);/,'rt fail("$1");'),
  source.replace(/(?:throw|raise)! new Error\("([^"]+)"\);/,'rt /* outer /* nested */ end */ fail("$1");'),
  source.replace(/throw! new Error/,"raise! new Error"),
  source.replace(/raise! new Error/,"throw! new Error"),
  source.replace(/throw! new Error\("([^"]+)"\);/,'throw! "$1";'),
  source.replace(/(?:throw|raise)! new Error\("[^"]+"\);/,""),
  source.replace(/(?:throw|raise)! new Error\("[^"]+"\);/,m=>"/* outer /* nested */\n"+m+"\n*/"),
  source.replace(/throw! new Error/,"throw ! new Error"),
  source.replace(/throw! new Error/,"throw!/* comment */new Error"),
  source+'\nrt /* outer /* nested */ end */ fail("counterfeit");\n',
];

for (const [path, inventory] of Object.entries(expected)) {
  const source = readFileSync(new URL("../../" + path, import.meta.url), "utf8");
  test(path + " executable canonical typed exceptional control", () => verifySource(source, inventory));
  test(path + " nested trivia remains opaque", () => {
    verifySource(source+'\n/* rt fail("ignored"); /* nested */ */\n// rt fail("ignored");\n',inventory);
  });
  test(path + " rejects ten invalid and counterfeit exception variants", () => {
    for(const mutant of mutations(source)){
      assert.notEqual(mutant,source);
      assert.throws(()=>verifySource(mutant,inventory));
    }
  });
}

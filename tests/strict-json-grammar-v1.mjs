// HOST_ONLY: syntax and duplicate-decoded-name oracle, not a general canonicalizer.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const catalog=JSON.parse(readFileSync(new URL('../contracts/fixtures/strict-json-grammar-v1.json',import.meta.url),'utf8'));
const hex=s=>Buffer.from(s,'utf8').toString('hex');
function read(h){
 assert.match(h,/^(?:[0-9a-f]{2})+$/);
 const s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.from(h,'hex'));
 const value=JSON.parse(s);
 let i=0;
 const ws=()=>{while(i<s.length&&/[ \t\r\n]/.test(s[i]))i++;};
 function str(){
  const start=i;assert.equal(s[i++],'"');
  while(i<s.length){
   const c=s[i++];
   if(c==='"'){
    const decoded=JSON.parse(s.slice(start,i));
    // JSON.parse accepts escaped isolated UTF-16 surrogates. Atto's
    // strict scalar-string profile refuses them in both names and values.
    for(const scalar of decoded){
     const cp=scalar.codePointAt(0);
     assert.ok(cp<0xd800||cp>0xdfff,'isolated UTF-16 surrogate');
    }
    return decoded;
   }
   if(c==='\\')i++;
  }
  throw Error('unterminated string');
 }
 function walk(depth){
  assert.ok(depth<=128,'bounded reference depth');ws();
  if(s[i]==='{'){
   i++;ws();const keys=new Set();if(s[i]==='}'){i++;return;}
   while(true){ws();const key=str();assert.ok(!keys.has(key),'duplicate decoded key');keys.add(key);ws();assert.equal(s[i++],':');walk(depth+1);ws();if(s[i]==='}'){i++;return;}assert.equal(s[i++],',');}
  }
  if(s[i]==='['){
   i++;ws();if(s[i]===']'){i++;return;}
   while(true){walk(depth+1);ws();if(s[i]===']'){i++;return;}assert.equal(s[i++],',');}
  }
  if(s[i]==='"'){str();return;}
  const m=/^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(s.slice(i));
  assert.ok(m,'scalar token');i+=m[0].length;
 }
 walk(0);ws();assert.equal(i,s.length);return value;
}
assert.equal(catalog.status,'CANDIDATE_GUEST_NOT_EXECUTED');
assert.equal(new Set(catalog.cases.map(c=>c.id)).size,catalog.cases.length);
let accepts=0,rejects=0;
for(const c of catalog.cases){
 if(c.expected==='accept'){assert.equal(hex(JSON.stringify(read(c.input_hex))),c.canonical_hex,c.id);accepts++;}
 else {assert.equal(c.expected,'reject');assert.throws(()=>read(c.input_hex),undefined,c.id);assert.equal(Object.hasOwn(c,'canonical_hex'),false);rejects++;}
}
assert.deepEqual([accepts,rejects],[5,7]);
for(const s of ['{"a":0,"a":1}','{"outer":{"a":0,"\\u0061":1}}','[{"a":1,"a":2}]','{"a\\u0062":1,"ab":2}'])assert.throws(()=>read(hex(s)));
for(const s of ['[{"a":1},{"a":2}]','{"a":{"a":1}}','{"a":1,"A":2}','{"a":1,"ab":2}'])assert.deepEqual(read(hex(s)),JSON.parse(s));
for(const h of ['22c08022','22eda08022','22f490808022','22ff22'])assert.throws(()=>read(h));
// Keep the shared 12-vector manifest byte-identical. These additional
// host controls exercise scalar identity, exact names and object-local scope.
const scalarRejects=[
 '"\\ud800"','"\\udc00"','"\\ud800x"','"\\ud800\\u0041"',
 '{"\\ud800":1}','{"outer":["\\udc00"]}',
 '{"😀":1,"\\ud83d\\ude00":2}',
 '{"WMeHpAB":1,"TZIrKXH":2,"\\u0057MeHpAB":3}'
];
const scalarAccepts=[
 ['"\\ud83d\\ude00"','"😀"'],
 ['{"\\ud83d\\ude00":1}','{"😀":1}'],
 ['{"é":1,"e\\u0301":2}','{"é":1,"é":2}'],
 ['{"Aa":1,"BB":2}','{"Aa":1,"BB":2}'],
 ['{"WMeHpAB":1,"TZIrKXH":2}','{"WMeHpAB":1,"TZIrKXH":2}'],
 ['{"TZIrKXH":2,"WMeHpAB":1}','{"TZIrKXH":2,"WMeHpAB":1}']
];
for(const input of scalarRejects)assert.throws(()=>read(hex(input)),undefined,input);
for(const [input,canonical] of scalarAccepts)assert.equal(JSON.stringify(read(hex(input))),canonical,input);
console.log(JSON.stringify({scope:'HOST_ONLY',accepts,rejects,negativeControls:8+scalarRejects.length,positiveControls:4+scalarAccepts.length}));

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
// Independent base-unit products, not expressions copied from catalog definitions.
const rows=[
 ["Hertz","1<Second>/1<Second>/1<Second>"],
 ["Newton","1<Kilogram>*1<Meter>/1<Second>/1<Second>"],
 ["Pascal","1<Kilogram>/1<Meter>/1<Second>/1<Second>"],
 ["Joule","1<Kilogram>*1<Meter>*1<Meter>/1<Second>/1<Second>"],
 ["Watt","1<Kilogram>*1<Meter>*1<Meter>/1<Second>/1<Second>/1<Second>"],
 ["Coulomb","1<Ampere>*1<Second>"],
 ["Volt","1<Kilogram>*1<Meter>*1<Meter>/1<Second>/1<Second>/1<Second>/1<Ampere>"],
 ["Farad","1<Ampere>*1<Ampere>*1<Second>*1<Second>*1<Second>*1<Second>/1<Kilogram>/1<Meter>/1<Meter>"],
 ["Ohm","1<Kilogram>*1<Meter>*1<Meter>/1<Second>/1<Second>/1<Second>/1<Ampere>/1<Ampere>"],
 ["Siemens","1<Ampere>*1<Ampere>*1<Second>*1<Second>*1<Second>/1<Kilogram>/1<Meter>/1<Meter>"],
 ["Weber","1<Kilogram>*1<Meter>*1<Meter>/1<Second>/1<Second>/1<Ampere>"],
 ["Tesla","1<Kilogram>/1<Second>/1<Second>/1<Ampere>"],
 ["Henry","1<Kilogram>*1<Meter>*1<Meter>/1<Second>/1<Second>/1<Ampere>/1<Ampere>"],
 ["Lux","1<Candela>/1<Meter>/1<Meter>"],
 ["Gray","1<Meter>*1<Meter>/1<Second>/1<Second>"],
 ["Katal","1<Mole>/1<Second>"]
];
export function derivedLinearCases(){
 assert.ok(process.env.ATTO_CANONICAL_MEASURE_SOURCE, "explicit canonical catalog path required");
 assert.ok(process.env.ATTO_DERIVED_LINEAR_SOURCE, "explicit derived catalog path required");
 const base=readFileSync(process.env.ATTO_CANONICAL_MEASURE_SOURCE);
 assert.equal(base.length,3072);
 assert.equal(createHash("sha256").update(base).digest("hex"),"a411966eb3188104cd13cc2201b4d1d0de1e12404378aba313b396ae726a3376");
 const extensionBytes=readFileSync(process.env.ATTO_DERIVED_LINEAR_SOURCE);
 assert.equal(extensionBytes.length,1691,"derived catalog byte count");
 assert.equal(createHash("sha256").update(extensionBytes).digest("hex"),"b0ffbaa2fdd3df3a9c3a2c73448765b5081ef9a42f47da16e342d7557f5f1e2a","derived catalog identity");
 const decoder=new TextDecoder("utf-8",{fatal:true});
 const extension=decoder.decode(extensionBytes);
 const baseText=decoder.decode(base);
 const split=baseText.indexOf("type PositiveInt");
 assert.ok(split>0);
 const pre=baseText.slice(0,split)+extension+"\n"+baseText.slice(split);
 const ok={kind:"value",decimal:"42"},deny=category=>({kind:"diagnostic",category});
 const cases=[];
 const add=(id,body,expected)=>cases.push({source:"generated-binding-derived-"+id+".atto",text:pre+"\npub fnc main() -> int { "+body+" }\n",expected});
 for(const [unit,expr] of rows){
  add(unit.toLowerCase()+"-identity","val a=42<"+unit+">; return a/1<"+unit+">;",ok);
  add(unit.toLowerCase()+"-vector","return 42<"+unit+">/("+expr+");",ok);
 }
 add("mixed","return (42<Newton>+1<Joule>)/1<Newton>;",deny("E_UNIT_DIMENSION"));
 add("erase","return 42<Newton>;",deny("E_UNIT_ERASURE"));
 add("residual-scale","return 42<Joule>/(1<Newton>*1<Centimeter>);",deny("E_UNIT_ERASURE"));
 add("conversion","return 1<Newton>.to_unit<Joule>()/1<Joule>;",deny("E_UNIT_DIMENSION"));
 return cases;
}

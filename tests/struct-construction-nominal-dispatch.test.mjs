// Abstract finite resolver; no implementation or native code proof.
import test from 'node:test';
function verifyNominalDispatch(){
 const identities=["int","bool","p::Value","q::Value","p::Other"];
 const aliases=new Map(identities.map(x=>[x,x]));aliases.set("LocalValue","p::Value");aliases.set("ForeignValue","q::Value");aliases.set("I","int");
 const flatten=new Map([["int","i64"],["bool","i32"],["p::Value","i64"],["q::Value","i64"],["p::Other","i64"]]);
 const vectors=ts=>[[],...ts.map(x=>[x]),...ts.flatMap(x=>ts.map(y=>[x,y]))];
 const decls=vectors(identities),inputs=vectors([...aliases.keys()]);
 const canonical=v=>v.map(x=>aliases.get(x));
 const key=v=>JSON.stringify(v);
 function resolver(family,args,mode="exact"){
   const norm=v=>mode==="flatten"?canonical(v).map(t=>flatten.get(t)):mode==="owner-short"?canonical(v).map(t=>t.split("::").at(-1)):mode==="arity"?[v.length]:mode==="alias-spelling"?v:canonical(v);
   const map=new Map();for(let i=0;i<family.length;i++){let k=key(norm(family[i]));if(map.has(k))return "duplicate";map.set(k,key(canonical(family[i])));}
   return map.get(key(norm(args)))??"no-match";
 }
 function oracle(family,args){const types=canonical(args);const canonicalFamily=family.map(canonical);if(new Set(canonicalFamily.map(key)).size!==family.length)return "duplicate";const matches=canonicalFamily.filter(v=>v.length===types.length&&v.every((x,i)=>x===types[i]));return matches.length===1?key(matches[0]):"no-match";}
 let checks=0;
 const defects={"flatten":null,"owner-short":null,"arity":null,"alias-spelling":null};
 for(const a of decls)for(const b of decls)for(const input of inputs){
   const family=[a,b], expected=oracle(family,input);
   if(resolver(family,input)!==expected||resolver([b,a],input)!==expected)throw Error("dispatch or ordering mismatch");
   checks+=2;
   for(const mode of Object.keys(defects))if(!defects[mode]&&resolver(family,input,mode)!==expected)defects[mode]={family,input,expected,actual:resolver(family,input,mode)};
 }
 let aliasDuplicates=0;
 for(const a of inputs)for(const b of inputs){if(key(canonical(a))===key(canonical(b))){if(resolver([a,b],a)!=="duplicate")throw Error("canonical duplicate admitted");aliasDuplicates++;}}
 if(Object.values(defects).some(x=>x===null))throw Error("undetected defective resolver");
 return {checks,aliasDuplicates,defects};
}
test('nominal overload dispatch independent of physical layout, aliases and order',()=>console.log(JSON.stringify(verifyNominalDispatch())));

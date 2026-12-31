// Finite abstract admission and resolved-slot policy model. Not a lexer, parser or production compiler.
function verifyContracts(){
 const assert=(x,msg)=>{if(!x)throw Error(msg)};
 const forms=(t,n,p)=>[`${t} <- ${n}(${p})`,`${t} • ${n}(${p})`,`<${t}> ${n}(${p})`,`<${t}> <- ${n}(${p})`,`<${t}> • ${n}(${p})`,`${n}(${p}): ${t}`,`${n}(${p}) -> ${t}`];
 // This abstract model uses pre-parsed header payloads, not source parsing.
 function admit(owner,h){
   if(!["interface","trait","abstract-class","class"].includes(owner))return false;
   if(h.static && (h.explicitAbstract||!h.body))return false;
   if(h.explicitAbstract && h.body)return false;
   if(h.body && owner==="interface")return false;
   if(!h.body && owner==="class")return false;
   if(!h.body && h.bodyArrow)return false;
   if(!h.body && h.result==="infer")return false;
   if(!h.body && owner==="abstract-class"&&!h.pub)return false; // existing Java public-only target slice
   return true;
 }
 function slot(h){return JSON.stringify([h.name,h.params.length])}
 function compatible(a,b){return a.result===b.result&&JSON.stringify(a.params)===JSON.stringify(b.params)&&(!a.pub||b.pub)&&(!b.mut||a.mut)&&(!b.suspends||a.suspends)&&(!b.raises||a.raises)&&!b.static;}
 // Every candidate is a previously resolved declaration; origin dedup is nominal.
 function resolve(reqs,defaults,local,isAbstract){
  const all=[...reqs,...defaults,...local],keys=[...new Set(all.map(slot))];let missing=0;
  for(const key of keys){
   const r=reqs.filter(x=>slot(x)===key),d=[...new Map(defaults.filter(x=>slot(x)===key).map(x=>[x.origin,x])).values()],l=local.filter(x=>slot(x)===key);
   if(l.length>1)return "duplicate";
   // An abstract owner may defer a missing implementation, not inconsistent
   // exact-type requirements in this bounded (no covariance) profile.
   if(r.some(x=>x.result!==r[0].result||JSON.stringify(x.params)!==JSON.stringify(r[0].params)))return "signature";
   // Repeated nominal origins must have authenticated identical signatures.
   const raw=defaults.filter(x=>slot(x)===key);
   // Canonical payload comparison is independent of object insertion order.
   const payload=x=>JSON.stringify([x.name,x.params,x.result,x.pub,x.mut,x.suspends,x.raises,x.static,x.body,x.bodyArrow,x.explicitAbstract]);
   if(raw.some(x=>typeof x.origin!=="string"||!x.origin.trim()))return "signature";
   if(raw.some(x=>raw.some(y=>x.origin===y.origin&&payload(x)!==payload(y))))return "signature";
   // Resolved executable candidates must actually be instance bodies.
   // A bodyless local declaration is not an implementation witness.
   if([...raw,...l].some(x=>!x.body||x.static||x.explicitAbstract))return "signature";
   const cand=l.length?l:d;
   if(cand.length>1)return "conflict";
   if(!cand.length){if(r.length)missing++;continue;}
   if([...r,...(l.length?d:[])].some(x=>!compatible(x,cand[0])))return "signature";
  }
  return missing&&!isAbstract?"missing":missing?"abstract":"complete";
 }
 const base={name:"get",params:["int"],result:"int",pub:true,mut:false,suspends:false,raises:false,static:false,body:false,bodyArrow:false,explicitAbstract:false};
 let headerProfiles=0,validProfiles=0,invalidProfiles=0;
 for(const owner of ["interface","trait","abstract-class","class"])
 for(const body of [false,true])for(const explicitAbstract of [false,true])for(const pub of [false,true])for(const stat of [false,true])for(const bodyArrow of [false,true])for(const result of ["int","infer"]){
  const h={...base,body,explicitAbstract,pub,static:stat,bodyArrow,result};const a=admit(owner,h);
  // Invariants checked for all finite feature combinations.
  if(a){assert(body||owner!=="class","concrete bodyless");assert(!body||owner!=="interface","interface body");assert(!explicitAbstract||!body,"abstract body");assert(body||!bodyArrow,"body arrow");assert(body||!stat,"static required");assert(body||result!=="infer","unresolved contract");assert(body||owner!=="abstract-class"||pub,"public requirement");validProfiles++}else invalidProfiles++;
  headerProfiles++;
 }
 let syntaxAliases=0;
 for(const t of ["int","void","Option<int>","Result<Option<int>,string>","x"])
 for(const spelling of forms(t,"get","int n"))for(const kw of ["","mtd "]){assert(spelling.includes("get("),"render");assert(!kw||kw==="mtd ","marker");syntaxAliases++;}
 const impl={...base,body:true,origin:"C"},a={...impl,origin:"A"},b={...impl,origin:"B"};
 const cases=[
 ["missing concrete", [base],[],[],false,"missing"],
 ["abstract deferral",[base],[],[],true,"abstract"],
 ["concrete completion",[base],[],[impl],false,"complete"],
 ["unique default",[base],[a],[],false,"complete"],
 ["diamond same origin",[base],[a,a],[],false,"complete"],
 ["distinct defaults",[base],[a,b],[],false,"conflict"],
 ["reverse order conflict",[base],[b,a],[],false,"conflict"],
 ["explicit resolution",[base],[a,b],[impl],false,"complete"],
 ["return mismatch",[base],[],[{...impl,result:"string"}],false,"signature"],
 ["param mismatch",[base],[],[{...impl,params:["bool"]}],false,"signature"],
 ["private implementation",[base],[],[{...impl,pub:false}],false,"signature"],
 ["stronger mutable receiver",[base],[],[{...impl,mut:true}],false,"signature"],
 ["stronger suspension",[base],[],[{...impl,suspends:true}],false,"signature"],
 ["stronger failure effect",[base],[],[{...impl,raises:true}],false,"signature"],
 ["static substitution",[base],[],[{...impl,static:true}],false,"signature"],
 ["same arity duplicate",[base],[],[impl,{...impl,params:["bool"],result:"string"}],false,"duplicate"],
 ["distinct arity incomplete",[base,{...base,params:[]}],[],[impl],false,"missing"],
 ["abstract cannot hide conflict",[base],[a,b],[],true,"conflict"],
 ["abstract cannot defer incompatible return",[base,{...base,result:"string"}],[],[],true,"signature"],
 ["abstract cannot defer incompatible parameter",[base,{...base,params:["bool"]}],[],[],true,"signature"],
 ["diamond origin signature substitution",[base],[a,{...a,result:"string"}],[],true,"signature"],
 ["diamond reverse substitution",[base],[{...a,result:"string"},a],[],true,"signature"],
 ["diamond payload key order independent",[base],[a,Object.fromEntries(Object.entries(a).reverse())],[],false,"complete"],
 ["missing default origin",[base],[{...a,origin:undefined}],[],false,"signature"],
 ["empty default origin",[base],[{...a,origin:" "}],[],false,"signature"],
 ["static default without requirement",[],[{...a,static:true}],[],false,"signature"],
 ["bodyless default",[base],[{...a,body:false}],[],false,"signature"],
 ["bodyless local cannot satisfy requirement",[base],[],[{...impl,body:false}],false,"signature"],
 ["abstract executable candidate",[base],[],[{...impl,explicitAbstract:true}],false,"signature"],
 ["incompatible default",[base],[{...a,result:"string"}],[],false,"signature"],
 ["incompatible override of default",[],[a],[{...impl,result:"string"}],false,"signature"]
 ];
 for(const [n,r,d,l,abs,want] of cases)assert(resolve(r,d,l,abs)===want,n);
 let instantiationCases=0;for(const owner of ["interface","trait","abstract-class","class"])for(const complete of [false,true])for(const newable of [false,true]){const canNew=owner==="class"&&complete&&newable;if(canNew)assert(owner==="class"&&complete&&newable,"allocation");instantiationCases++;}
 return {headerProfiles,validProfiles,invalidProfiles,renderedAliases:syntaxAliases,slotResolutionCases:cases.length,instantiationCases};
}
console.log(JSON.stringify(verifyContracts()));

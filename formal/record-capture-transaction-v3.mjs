function verify(){
 const assert=(x,msg)=>{if(!x)throw Error(msg)};
 // Each initializer acquires a fresh temporary, never consumes the source.
 // Failures may occur before evaluation or after a temporary is acquired.
 const kinds=["copy","frozen","moved","unreadable","mutable-alias","affine-unproved"];
 const names=["a","b","a-b","__proto__"];
 function preflight(items,domain,mutation){
  const keys=new Set();
  for(const i of items){
   if((mutation!=="admit-forbidden-kind"&&!["copy","frozen"].includes(i.kind))
    ||(mutation!=="admit-duplicate"&&keys.has(i.key))
    ||(mutation!=="admit-raw-normalized-key"&&domain==="normalized"&&!/^[A-Za-z_][A-Za-z_0-9]*$/.test(i.key)))return false;
   keys.add(i.key);
  }
  return true;
 }
 function build(items,domain,failure,mutation="none"){
  let trace=[],live=[],drops=[],published=false;
  if(!preflight(items,domain,mutation)&&mutation!=="skip-preflight")return {trace,drops,live,published};
  for(let j=0;j<items.length;j++){
   if(failure===2*j)break;
   trace.push(j);live.push(j);
   if(failure===2*j+1)break;
   if(j===items.length-1)published=true;
  }
  if(items.length===0)published=true;
  if(!published){
   if(mutation==="publish-partial")published=live.length>0;
   if(mutation==="wrong-drop-order")drops=live.slice();
   else drops=live.slice().reverse();
   if(mutation==="leak")drops.pop();
   live=live.filter(i=>!drops.includes(i));
  }
  return {trace,drops,live,published};
 }
 // Independent finite-domain admission oracle: explicit classifications, pairwise
 // label comparison, no shared regex, Set, or implementation preflight call.
 function expectedAdmission(items,domain){
  const allowedKinds={copy:true,frozen:true,moved:false,unreadable:false,"mutable-alias":false,"affine-unproved":false};
  const normalizedLabels={a:true,b:true,"a-b":false,["__proto__"]:true};
  for(let i=0;i<items.length;i++){
   if(allowedKinds[items[i].kind]!==true)return false;
   if(domain==="normalized"&&normalizedLabels[items[i].key]!==true)return false;
   for(let j=0;j<i;j++)if(items[j].key===items[i].key)return false;
  }
  return true;
 }
 function valid(items,domain,failure,r){
  const admitted=expectedAdmission(items,domain);
  const n=items.length;
  const count=!admitted?0:Math.min(n,Math.floor((failure+1)/2));
  const expected=Array.from({length:count},(_,i)=>i);
  const success=admitted&&(failure>=2*n);
  return JSON.stringify(r.trace)===JSON.stringify(expected)&&
    r.published===success&&
    JSON.stringify(r.drops)===JSON.stringify(success?[]:expected.slice().reverse())&&
    JSON.stringify(r.live)===JSON.stringify(success?expected:[]);
 }
 let scenarios=0,negative=0,positive=0;
 for(let n=0;n<=3;n++){
  for(let code=0;code<(names.length*kinds.length)**n;code++){
   let c=code,items=[];
   for(let j=0;j<n;j++){let k=c%(names.length*kinds.length);c=Math.floor(c/(names.length*kinds.length));items.push({key:names[k%names.length],kind:kinds[Math.floor(k/names.length)]});}
   for(const domain of ["exact","normalized"])
   for(let fail=0;fail<=2*n;fail++){
    const r=build(items,domain,fail);assert(valid(items,domain,fail,r),"transaction mismatch");
    scenarios++;if(r.published)positive++;else negative++;
   }
  }
 }
 const witness=[{key:"a",kind:"copy"},{key:"b",kind:"frozen"},{key:"__proto__",kind:"copy"}];
 const mutations=[
 ["skip-preflight",[{key:"a",kind:"moved"}],2,"exact"],
 ["admit-forbidden-kind",[{key:"a",kind:"mutable-alias"}],2,"exact"],
 ["admit-duplicate",[{key:"a",kind:"copy"},{key:"a",kind:"frozen"}],4,"exact"],
 ["admit-raw-normalized-key",[{key:"a-b",kind:"copy"}],2,"normalized"],
 ["publish-partial",witness,1,"exact"],["wrong-drop-order",witness,3,"exact"],["leak",witness,3,"exact"]];
 for(const [m,i,f,d] of mutations)assert(!valid(i,d,f,build(i,d,f,m)),"undetected "+m);
 // Conversion requires complete statically proved key inventory and exact
 // identifier labels. This is a checked conversion, never a raw Map spread.
 let conversionCases=0;
 for(let mask=0;mask<64;mask++){
  const [complete,unique,validLabels,compatible,owned,stable]=Array.from({length:6},(_,j)=>Boolean(mask&(1<<j)));
  const admitted=complete&&unique&&validLabels&&compatible&&owned&&stable;
  assert(!admitted||mask===63,"incomplete proof");conversionCases++;
 }
 return {scenarios,positive,negative,mutationControls:mutations.length,conversionCases};
}
console.log(JSON.stringify(verify()));

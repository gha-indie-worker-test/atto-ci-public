// Bounded scalar Pair refinement, not a compiler/allocator proof.
// Two lexical scopes, two names, three static keys, two copy-safe integer values.
// const/let only; no val, non-Copy referents, runtime string keys or host allocation claim.
// capture abstracts a RHS reading the old visible Pair's scalar value, not implicit extraction.
function verifyPairRefinement(){
 const keys=["x","y","explicit"], values=[0,5], modes=["const","let"];
 const actions=[{op:"enter"},{op:"leave"}];
 for(const name of ["x","y"]) {
  for(const mode of modes){
   for(const value of values) for(const key of keys) actions.push({op:"declare",name,mode,key,value});
   actions.push({op:"alias",name,mode,from:name==="x"?"y":"x"});
   actions.push({op:"capture",name,mode});
   actions.push({op:"fail",name,mode});
  }
  for(const key of keys)for(const value of values)actions.push({op:"rebind",name,key,value});
  actions.push({op:"write",name});
 }
 const slot=(mode,key,value)=>({mode,key,value});
 const snapshot=r=>[r.inner!==null,...["x","y"].map(n=>r.outer[n]??null),...["x","y"].map(n=>r.inner?.[n]??null)];
 const observe=l=>[l.depth===1,...l.m.map((mode,j)=>mode===null?null:slot(mode,l.k[j],l.v[j]))];
 function ref(r,a){
  const next={outer:{...r.outer},inner:r.inner===null?null:{...r.inner}};
  const scope=next.inner??next.outer;
  const resolve=n=>next.inner?.[n]??next.outer[n];
  const reject=()=>[false,r];
  switch(a.op){
   case "enter": if(next.inner!==null)return reject();next.inner={};break;
   case "leave": if(next.inner===null)return reject();next.inner=null;break;
   case "declare": case "alias": case "capture": case "fail":{
    if(scope[a.name]||a.op==="fail")return reject();
    const old=resolve(a.from??a.name);
    if(a.op==="alias"||a.op==="capture"){
     if(!old)return reject();
     scope[a.name]=slot(a.mode,a.op==="alias"?old.key:a.name,old.value);
    }else scope[a.name]=slot(a.mode,a.key,a.value);
    break;
   }
   case "rebind": {
    const target=next.inner?.[a.name]?next.inner:next.outer;
    if(target[a.name]?.mode!=="let")return reject();
    target[a.name]=slot("let",a.key,a.value);break;
   }
   default:return reject();
  }
  return [true,next];
 }
 function lower(l,a,mutant=""){
  const t={depth:l.depth,m:l.m.slice(),k:l.k.slice(),v:l.v.slice()};
  const reject=()=>[false,l], index=n=>n==="x"?0:1;
  const resolve=n=>{const i=index(n);return t.depth&&t.m[i+2]!==null?i+2:i};
  const put=(i,m,k,v)=>{t.m[i]=m;t.k[i]=k;t.v[i]=v};
  if(a.op==="enter"){if(t.depth)return reject();t.depth=1;}
  else if(a.op==="leave"){if(!t.depth)return reject();t.depth=0;put(2,null,null,null);put(3,null,null,null);}
  else if(a.op==="write")return reject();
  else if(a.op==="rebind"){
   const i=resolve(a.name);
   if(t.m[i]!=="let")return reject();
   put(i,"let",mutant==="stale-key"?t.k[i]:a.key,a.value);
   if(mutant==="alias-updated"){const j=resolve(a.name==="x"?"y":"x");if(t.m[j]!==null)put(j,t.m[j],a.key,a.value);}
  }else{
   const i=index(a.name)+2*t.depth;
   if(t.m[i]!==null)return reject();
   if(a.op==="fail"){
    if(mutant==="partial-publish"){put(i,a.mode,a.name,0);return [false,t];}
    return reject();
   }
   if(a.op==="alias"||a.op==="capture"){
    if(mutant==="early-binder"&&a.op==="capture")put(i,a.mode,a.name,0);
    const j=resolve(a.from??a.name);
    if(t.m[j]===null)return reject();
    put(i,a.mode,a.op==="capture"||mutant==="alias-renames"?a.name:t.k[j],t.v[j]);
   }else put(i,a.mode,a.key,a.value);
  }
  return [true,t];
 }
 const signature=JSON.stringify, eq=(a,b)=>signature(a)===signature(b);
 const initR={outer:{},inner:null},initL={depth:0,m:Array(4).fill(null),k:Array(4).fill(null),v:Array(4).fill(null)};
 const todo=[[initR,initL]],seen=new Set([signature(snapshot(initR))]);
 const killed={"stale-key":0,"alias-renames":0,"partial-publish":0,"early-binder":0,"alias-updated":0};
 let edges=0,denials=0;
 for(let at=0;at<todo.length;at++){
  const [r,l]=todo[at];
  if(!eq(snapshot(r),observe(l)))throw Error("state mismatch");
  for(const a of actions){
   const [ok,r2]=ref(r,a),[pass,l2]=lower(l,a);
   const expected=snapshot(r2);
   if(ok!==pass||!eq(expected,observe(l2)))throw Error(signature({r,a,expected,actual:observe(l2)}));
   if(!ok){denials++;if(!eq(snapshot(r),expected))throw Error("denial changed state");}
   for(const m of Object.keys(killed)){
    const [mk,ml]=lower(l,a,m);
    if(mk!==ok||!eq(expected,observe(ml)))killed[m]++;
   }
   const s=signature(expected);
   if(!seen.has(s)){seen.add(s);todo.push([r2,l2]);}
   edges++;
  }
 }
 if(Object.values(killed).some(n=>n===0))throw Error("surviving mutation");
 return {states:seen.size,edges,denials,actions:actions.length,killed};
}
console.log(JSON.stringify(verifyPairRefinement()));

// HOST_ONLY: finite abstract type/key/slot refinement, not a compiler proof.
const keys=['a','x','z',null,'bad-name'], names=['a','x'], kinds=['scalar','Pair','Entry','lookalike'];
const vals=kinds.flatMap(kind=>names.flatMap(name=>keys.map(key=>({kind,name,key,payload:7,whole:kind+':'+name+':'+key}))));
const formals=['a','x'];
function lower(v,pun=true){
  if(!pun)return {label:v.name,value:v.whole};
  if(v.kind!=='Pair')return {label:v.name,value:v.whole};
  if(v.key===null||!formals.includes(v.key))return null;
  return {label:v.key,value:v.payload};
}
function bind(xs){
  if(xs.some(x=>x===null))return null;
  const labels=xs.map(x=>x.label);
  if(labels.length!==2||new Set(labels).size!==2||labels.some(x=>!formals.includes(x)))return null;
  return {slots:formals.map(f=>xs.find(x=>x.label===f).value),trace:xs.map((_,i)=>i)};
}
let checks=0,accept=0,reject=0;const caught=new Set();
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
for(const u of vals)for(const v of vals)for(const pu of [false,true])for(const pv of [false,true]){
  const input=[u,v], flags=[pu,pv];
  const expected=input.map((x,i)=>flags[i]&&x.kind==='Pair'?(x.key!==null&&formals.includes(x.key)?{label:x.key,value:7}:null):{label:x.name,value:x.whole});
  const result=bind(input.map((x,i)=>lower(x,flags[i])));
  if(!eq(result,bind(expected)))throw Error('refinement');
  result===null?reject++:accept++;checks++;
  const lexical=bind(input.map(x=>({label:x.name,value:x.whole})));
  if(!eq(result,lexical))caught.add('erase-pun-before-types');
  const fallback=bind(input.map((x,i)=>lower(x,flags[i])??{label:x.name,value:x.whole}));
  if(!eq(result,fallback))caught.add('dynamic-key-fallback');
  const duck=bind(input.map((x,i)=>flags[i]&&x.kind==='lookalike'?lower({...x,kind:'Pair'}):lower(x,flags[i])));
  if(!eq(result,duck))caught.add('structural-lookalike');
}
let joins=0;
for(const a of keys)for(const b of keys){
  const fact=a!==null&&a===b?a:null;
  if((fact!==null)!==(a!==null&&b!==null&&a===b))throw Error('join');
  joins++;
}
const renamed={kind:'Pair',name:'x',key:'a',whole:'whole pair',payload:7};
if(eq(lower(renamed,true),lower(renamed,false)))throw Error('formatter control');
caught.add('unsafe-formatter-pun');
if(caught.size!==4)throw Error('mutation control missing');
console.log(JSON.stringify({checks,accept,reject,joins,mutants:[...caught].sort(),scope:'two required slots; abstract nominal types and key facts'}));

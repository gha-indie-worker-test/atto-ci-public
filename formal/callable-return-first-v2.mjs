// Bounded header recognizer and exhaustive abstract punctuation check; not a production compiler.
function verify(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const forms=["T <-","T •","<T>","<T> <-","<T> •"];
 const reserved=new Set(["pub","mtd","fnc","routine","mut","static","external","return","end","as","define"]);
 function parse(s,ctx){
  const re=/\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|<-|->|•|[A-Za-z_][A-Za-z_0-9]*|[<>(){},:;]/gy;
  let a=[],i=0;
  while(i<s.length){re.lastIndex=i;const m=re.exec(s);if(!m)throw Error("lex "+i);i=re.lastIndex;if(!/^\s|^\/[/*]/.test(m[0]))a.push(m[0]);}
  i=0;
  const take=x=>a[i]===x?(i++,true):false,need=x=>{if(!take(x))throw Error("expected "+x)},id=()=>{const x=a[i++];if(!/^[A-Za-z_][A-Za-z_0-9]*$/.test(x??"")||reserved.has(x))throw Error("identifier");return x;};
  const type=(d=0)=>{if(d>24)throw Error("depth");let t=id();if(take("<")){let ts=[type(d+1)];while(take(","))ts.push(type(d+1));need(">");t+="<"+ts.join(",")+">";}return t;};
  const pub=take("pub"),ext=take("external"),explicit=take("mtd");
  let receiver=ctx==="root"?null:{owner:ctx,mode:"read",binder:"self"};
  if(a[i]==="("){
   if(ctx!=="root"||!explicit)throw Error("explicit receiver requires mtd in this profile");
   need("(");const mut=take("mut"),first=id();let owner,binder;
   if(take(":")){binder=first;owner=id();}else if(a[i]===")"){owner=first;binder="self";}else{owner=first;binder=id();}
   need(")");receiver={owner,mode:mut?"mut":"read",binder};
  }
  let result;
  if(take("<")){result=type();need(">");if(!take("<-"))take("•");}
  else {result=type();if(!take("<-"))need("•");}
  const name=id(),generics=[];
  if(take("<")){do{let n=id();if(generics.includes(n))throw Error("duplicate generic");generics.push(n);}while(take(","));need(">");}
  need("(");const params=[];
  if(!take(")")){do{const t=type(),n=id();if(params.some(p=>p.name===n)||receiver?.binder===n||generics.includes(n))throw Error("duplicate binding");params.push({type:t,name:n});}while(take(","));need(")");}
  let abstract=take(";");
  if(!abstract){need("{");need("}");}
  if(i!==a.length)throw Error("trailing");
  if(abstract&&ctx!=="interface"&&ctx!=="trait")throw Error("bodyless outside contract");
  if(!abstract&&ctx==="interface")throw Error("interface body");
  if(abstract&&result==="infer")throw Error("unresolved bodyless infer in bounded profile");
  if(ext&&(!receiver||ctx!=="root"||!explicit||pub||result!=="void"||!["init","receive"].includes(name)||abstract||(name==="init"?params.length!==0:params.length!==1||!/^ActorMail<.+>$/.test(params[0].type))))throw Error("lifecycle");
  return {kind:receiver?"instance":"receiverless",pub,ext,receiver,name,generics,params,result,abstract};
 }
 const render=(f,t,n="get",p="int n")=>f.replace("T",t)+" "+n+"("+p+")";
 const types=["int","void","x","Option<int>","Result<Option<int>,string>","Tuple<int,Option<string>>","T"];
 let positive=0,negative=0,controls=0;
 for(const [ctx,tail] of [["root","{}"],["class","{}"],["actor","{}"],["struct","{}"],["interface",";"],["trait",";"],["trait","{}"]])
  for(const t of types){let base;for(const f of forms)for(const kw of ["","mtd "]){const s="pub "+kw+render(f,t,t==="T"?"get<T>":"get")+" "+tail;const v=JSON.stringify(parse(s,ctx));if(base===undefined)base=v;assert(v===base,s);positive++;}}
 for(const rec of ["(C self)","(self: C)","(mut self: C)","(C)","(A a)"])
  for(const t of types){let base;for(const f of forms){const s="pub mtd "+rec+" "+render(f,t,t==="T"?"get<T>":"get")+" {}";const v=JSON.stringify(parse(s,"root"));if(base===undefined)base=v;assert(v===base,s);positive++;}}
 const bad=["int <- • get()","int • <- get()","<int> <- • get()","<int> • <- get()","<int> <- <- get()","<int> • • get()","<int> get():int","<int> <- get()->int","int <- get():int","int • get()->int","<int> -> get()","int < - get()","int · get()","int ∙ get()","<int> * get()","<> get()","<Option<int> get()","<int,string> get()","int get()","fnc int <- get()","routine <int> get()","<int> get<T,T>()"];
 const reject=(s,c)=>{let failed=false;try{parse(s,c);}catch{failed=true;}assert(failed,s);negative++;};
 for(const [ctx,tail] of [["root","{}"],["class","{}"],["actor","{}"],["interface",";"],["trait",";"],["trait","{}"]])for(const b of bad)reject(b+" "+tail,ctx);
 for(const [s,c] of [["int <- get();","root"],["mtd <int> get();","class"],["<int> get() {}","interface"],["<infer> get();","interface"],["(C self) int <- get() {}","root"],["mtd <int> (C self) get() {}","root"],["mtd (C self) <int> get(int self) {}","root"],["mtd <T> get<T>(T T) {}","class"],["pub external mtd (A a) <void> init() {}","root"],["external mtd (A a) <int> init() {}","root"],["external mtd (A a) <void> receive(int n) {}","root"],["external mtd (A a) <void> init(int n) {}","root"]])reject(s,c);
 for(const f of forms){assert(parse("external mtd (A a) "+render(f,"void","init","")+" {}","root").ext,"init");assert(parse("external mtd (A a) "+render(f,"void","receive","ActorMail<int> mail")+" {}","root").ext,"receive");controls+=2;}
 const slot=v=>JSON.stringify([v.kind,v.receiver?.owner??null,v.name,v.generics.length,v.params.map(p=>p.type)]);
 assert(slot(parse("mtd (C self) int <- get() {}","root"))===slot(parse("mtd (mut self: C) <string> • get() {}","root")),"return and receiver mode do not split slot");controls++;
 assert(slot(parse("mtd (C self) int <- get() {}","root"))!==slot(parse("mtd (A a) int <- get() {}","root")),"owner distinct");controls++;
 assert(parse("mtd <int> get() {}","root").receiver===null,"no invented receiver");controls++;
 assert(parse("<T> get<T>(T value) {}","class").generics[0]==="T","post-name binder");controls++;
 // Exhaust the finite abstract punctuation alphabet; exactly five valid patterns.
 const admitted=new Set(["T L","T B","A T Z","A T Z L","A T Z B"]);
 const alpha=["T","L","B","A","Z","R"];let abstractSequences=0,accepted=0;
 function walk(xs,n){const key=xs.join(" ");const count=forms.filter(f=>f.replace("<","A ").replace(">"," Z").replace("<-","L").replace("•","B").replace("A -","L")===key).length;assert(count===(admitted.has(key)?1:0),"abstract "+key);abstractSequences++;if(count)accepted++;if(n)for(const x of alpha)walk([...xs,x],n-1);}
 walk([],5);assert(accepted===5,"five forms");
 return {positive,negative,semanticControls:controls,abstractSequences,accepted};
}
console.log(JSON.stringify(verify()));

// Bounded reference recognizer; not a compiler and not a complete lexer.
function checkModel(){
 const assert=(x,msg)=>{if(!x)throw Error(msg)};
 const lex=s=>{const re=/\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|<-|->|•|[A-Za-z_][A-Za-z_0-9]*|[<>(){},:]/gy;let a=[],i=0;while(i<s.length){re.lastIndex=i;const m=re.exec(s);if(!m)throw Error("LEX "+i);i=re.lastIndex;if(!/^\s|^\/[/*]/.test(m[0]))a.push(m[0]);}return a;};
 const parse=(source,context)=>{let a=lex(source),i=0;const take=x=>a[i]===x?(i++,true):false,need=x=>{if(!take(x))throw Error("expected "+x)},id=()=>{let x=a[i++];if(!/^[A-Za-z_][A-Za-z_0-9]*$/.test(x??""))throw Error("identifier");return x},type=(d=0)=>{if(d>16)throw Error("type depth");let t=id();if(take("<")){let xs=[type(d+1)];while(take(","))xs.push(type(d+1));need(">");t+="<"+xs.join(",")+">";}return t;},params=()=>{need("(");let out=[];if(!take(")")){do{let t=type();let n=id();if(out.some(p=>p.name===n))throw Error("duplicate parameter");out.push({type:t,name:n});}while(take(","));need(")");}return out;};
 let pub=take("pub"),external=take("external"),kind=id();if(!["fnc","routine","mtd"].includes(kind))throw Error("kind");let receiver=null;
 if(kind==="mtd"){if(context==="root"){need("(");let mut=take("mut"),first=id(),owner,binder;if(take(":")){binder=first;owner=id();}else{owner=first;binder=id();}need(")");receiver={owner,mode:mut?"mut":"read",binder};}else receiver={owner:context,mode:"read",binder:"self"};}
 else if(context!=="root")throw Error("bounded profile only models explicit mtd inline");
 let name,ps,result;
 if(take("<")){result=type();need(">");name=id();ps=params();}
 else if(a[i+1]==="("){name=id();ps=params();if(take(":")){result=type();take("->");}else{need("->");result=type();}}
 else{result=type();if(!take("<-"))need("•");name=id();ps=params();}
 need("{");need("}");if(i!==a.length)throw Error("trailing");
 if(receiver&&ps.some(p=>p.name===receiver.binder))throw Error("receiver shadow");
 return {kind,pub,external,receiver,name,params:ps,result};
 };
 const render=(form,n,p,t)=>[`${n}(${p}): ${t}`,`${n}(${p}) -> ${t}`,`${n}(${p}): ${t} ->`,`${t} <- ${n}(${p})`,`${t} • ${n}(${p})`,`<${t}> ${n}(${p})`][form];
 const types=["int","void","infer","x","Option<int>","Result<Option<int>,string>","Tuple<int,Option<string>>"];
 const heads=[["fnc","root"],["routine","root"],["mtd (C self)","root"],["mtd (self: C)","root"],["mtd (mut self: C)","root"],["mtd (A a)","root"],["mtd","C"],["mtd","A"],["mtd","S"]];
 let positive=0,negative=0;
 for(const [head,ctx] of heads)for(const t of types){let base=null;for(let form=0;form<6;form++){const source=`pub ${head} ${render(form,"get","int n",t)} {}`;const got=JSON.stringify(parse(source,ctx));if(base===null)base=got;assert(base===got,source);positive++;}}
 for(const [head,ctx] of heads){for(const bad of ["get(int n)","<int> get(int n): int","<int> get(int n) -> int","int <- get(int n): int","int • get(int n) -> int","int < - get(int n)","int · get(int n)","int ∙ get(int n)","<> get(int n)","<Option<int> get(int n)","<int,string> get(int n)","get(int n) -> int ->","get(int n): int -> ->"]){let rejected=false;try{parse(`pub ${head} ${bad} {}`,ctx);}catch{rejected=true;}assert(rejected,bad);negative++;}}
 for(const source of ["mtd (C self) get(int self): int {}","mtd (C self) <int> get(int self) {}","mtd <int> (C self) get() {}"]){let rejected=false;try{parse(source,"root");}catch{rejected=true;}assert(rejected,source);negative++;}
 assert(JSON.stringify(parse("mtd (C self) get():int {}","root"))===JSON.stringify(parse("mtd (self: C) <int> get() {}","root")),"receiver alias");
 assert(parse("mtd (mut self: C) <int> get() {}","root").receiver.mode==="mut","mode preserved");
 assert(parse("mtd (A a) <int> get() {}","root").receiver.owner==="A","owner preserved");
 return {positive,negative,semanticControls:3};
}
console.log(JSON.stringify(checkModel()));

// Independent bounded grammar/typing checker; no compiler imports.
// Run: node conformance/nested-record-fragment-model.mjs
// Scope: static ASCII identifier fields, integer witness, empty literal
// aliases, nonempty Records, comma lists. No grouping, lambdas, Entries,
// effects, quoted keys, runtime ownership or full-language claims.
const atoms=[
 ['42','Int'],['()','AutoParen'],['(.)','Unit'],['{}','AutoBrace'],
 ['[]','AutoBracket'],['.{}','Record0'],['{||}','Record0'],
 ['.()','Tuple0'],['(||)','Tuple0'],['.(.)','Tuple1'],
 ['.((.))','Tuple1'],['(| . |)','Tuple1'],['(| (.) |)','Tuple1'],
];
const forms=[
 ['(',')'],['{','}'],['.{' ,'}'],['{ |','| }'],
];
const lex=source=>{
 const result=[];let rest=source;
 while(rest.length){
  const match=/^(?:\s+|\.\(|\.\{|\|\||[A-Za-z_][A-Za-z_0-9]*|[0-9]+|[{}()[\]|.,=:])/.exec(rest);
  if(!match)return null;
  const token=match[0];rest=rest.slice(token.length);
  if(!/^\s+$/.test(token))result.push(token);
 }
 return result;
};
const matchAt=(tokens,at,pattern)=>pattern.every((t,i)=>tokens[at+i]===t);
const atomRules=atoms.map(([source,tag])=>[lex(source),tag]);
const recordRules=forms.map(([open,close])=>[lex(open),lex(close)]);
// Relational recognizer: try ALL productions and preserve all derivations.
// A unique complete derivation is required; never choose the first match.
function parseAt(tokens,at,depth=0){
 if(depth>5)return [];
 const results=[];
 for(const [pattern,tag] of atomRules)
  if(matchAt(tokens,at,pattern))results.push({end:at+pattern.length,ast:{tag}});
 for(const [open,close] of recordRules){
  if(!matchAt(tokens,at,open))continue;
  function fields(pos,prior){
   if(prior.length>=2||!/^[a-z][a-z0-9_]*$/.test(tokens[pos]??'')||
      !['=',':'].includes(tokens[pos+1]))return;
   const name=tokens[pos];
   for(const child of parseAt(tokens,pos+2,depth+1)){
    const next=[...prior,[name,child.ast]];
    if(matchAt(tokens,child.end,close))
     results.push({end:child.end+close.length,ast:{tag:'Record',fields:next}});
    if(tokens[child.end]===',')fields(child.end+1,next);
   }
  }
  fields(at+open.length,[]);
 }
 return results;
}
function parse(source){
 const tokens=lex(source);if(!tokens)return [];
 return parseAt(tokens,0).filter(x=>x.end===tokens.length).map(x=>x.ast);
}
const closedKinds=['Int','Unit','Map','Record0','Tuple0','Tuple1','Array'];
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function type(ast,expected=null){
 if(ast.tag==='AutoParen')return ['Record0','Tuple0'].includes(expected)?expected:'Unit';
 if(ast.tag==='AutoBrace')return expected==='Record0'?'Record0':'Map';
 if(ast.tag==='AutoBracket')return expected==='Tuple0'?'Tuple0':'Array';
 if(ast.tag!=='Record')return ast.tag;
 const names=ast.fields.map(([name])=>name);
 if(new Set(names).size!==names.length)return null;
 const context=expected?.record??[];
 const record=[];
 for(const [name,child] of ast.fields){
  const t=type(child,context.find(([k])=>k===name)?.[1]??null);
  if(t===null)return null;
  record.push([name,t]);
 }
 record.sort(([a],[b])=>a<b?-1:a>b?1:0);
 return {record};
}
function must(condition,message){if(!condition)throw Error(message);}
const wrap=(style,name,source)=>{
 const [open,close]=forms[style];
 const sep=style===1?':':'=';
 return open+name+sep+source+close;
};
const pair=(style,a,b,reverse=false)=>{
 const [open,close]=forms[style];
 const sep=style===1?':':'=';
 const left='a'+sep+a,right='b'+sep+b;
 return open+(reverse?right+','+left:left+','+right)+close;
};
const sources=new Set(atoms.map(([s])=>s));let layer=[...sources];
for(let depth=1;depth<=3;depth++){
 layer=layer.flatMap(s=>forms.map((_,i)=>wrap(i,'child',s)));
 for(const s of layer)sources.add(s);
}
for(let i=0;i<4;i++)for(const [a] of atoms)for(const [b] of atoms){
 sources.add(pair(i,a,b));sources.add(pair(i,a,b,true));
}
let syntax=0,mutations=0,contexts=0,explicit=0,order=0;
for(const s of sources){
 const parses=parse(s);
 must(parses.length===1,'not unique: '+s);syntax++;
 // Replace the last delimiter with unmatched ']' on a Record. The
 // generated grammar contains no record production ending with ']'.
 if(parses[0].tag==='Record'){
  must(parse(s.slice(0,-1)+']').length===0,'crossed close: '+s);mutations++;
 }
}
for(const [source,tag] of atoms){
 const ast=parse(source)[0];
 for(const expected of [null,...closedKinds]){
  const inferred=type(ast,expected);contexts++;
  if(!tag.startsWith('Auto')){
   must(inferred===tag,'explicit kind changed: '+source);explicit++;
  }else{
   const predicted=tag==='AutoParen'?(['Record0','Tuple0'].includes(expected)?expected:'Unit'):
    tag==='AutoBrace'?(expected==='Record0'?'Record0':'Map'):
    expected==='Tuple0'?'Tuple0':'Array';
   must(inferred===predicted,'context judgment mismatch');
  }
 }
}
for(let i=0;i<4;i++)for(const [a] of atoms)for(const [b] of atoms){
 const x=parse(pair(i,a,b))[0],y=parse(pair(i,a,b,true))[0];
 must(equal(type(x),type(y)),'field-order shape mismatch');order++;
}
const bad=['. ()','. {}','(a=42 b=42)','{a:42 b:42}','(a={b:42))','{a:(b=42}}','(a:=42)','{a=>42}','(a=42, b=)','{a:42, b:}'];
for(const s of bad){must(parse(s).length===0,'invalid syntax accepted: '+s);mutations++;}
for(let i=0;i<4;i++){
 const s=pair(i,'42','42').replace('b'+(i===1?':':'='),'a'+(i===1?':':'='));
 const p=parse(s);
 must(p.length===1&&type(p[0])===null,'duplicate field accepted: '+s);
}
// Check recursive propagation into the selected member and non-interference
// from siblings. Independent judgment for each literal uses its source tag.
const canonicalContext={Unit:'(.)',Map:'{}',Record0:'.{}',Tuple0:'.()',Tuple1:'.(.)',Int:'42',Array:'[]'};
let recursive=0,zeroSeparation=0;
for(let i=0;i<4;i++)for(let j=0;j<4;j++)for(const [source,tag] of atoms)for(const k of closedKinds){
 const context={record:[['child',{record:[['leaf',k]]}],['sibling','Record0']]};
 const inner=wrap(j,'leaf',source);
 const [open,close]=forms[i],sep=i===1?':':'=';
 const src=open+'child'+sep+inner+',sibling'+sep+'{}'+close;
 const ast=parse(src);
 must(ast.length===1,'recursive parse');
 const expectedLeaf=tag==='AutoParen'?(['Record0','Tuple0'].includes(k)?k:'Unit'):
  tag==='AutoBrace'?(k==='Record0'?'Record0':'Map'):
  tag==='AutoBracket'?(k==='Tuple0'?'Tuple0':'Array'):tag;
 must(equal(type(ast[0],context),{record:[['child',{record:[['leaf',expectedLeaf]]}],['sibling','Record0']]}),'recursive context mismatch '+src);
 recursive++;
}
const zero=['Unit','Map','Record0','Tuple0','Tuple1'];
for(const a of zero)for(const b of zero){
 must(equal(type(parse(canonicalContext[a])[0]),type(parse(canonicalContext[b])[0]))===(a===b),'zero kind collision');zeroSeparation++;
}
console.log(JSON.stringify({scope:'bounded reference fragment only',uniqueParses:syntax,rejectedSyntax:mutations,contextJudgments:contexts,explicitKindChecks:explicit,fieldOrderChecks:order,duplicateFieldRejections:4,recursiveContextChecks:recursive,zeroKindPairChecks:zeroSeparation}));

// Capture reference fragment: ordinary expression sites only. The candidate key-domain
// check uses a restricted ASCII identifier subset, not the production Unicode policy.
// All parenthesized capture and colon/comma forms are outside this fragment.
// A fragment rejection is not a language-level rejection; consult current unit-tuple-record-v3.md.
function captureReference() {
  const must=(v,msg)=>{if(!v)throw Error(msg)};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const lex=s=>{const out=[];while(s.length){const m=/^(?:\s+|\.\{|\{\||\|\}|:=|=>|[A-Za-z_][A-Za-z_0-9]*|[0-9]+|[{}():,=])/.exec(s);if(!m)return null;s=s.slice(m[0].length);if(!/^\s+$/.test(m[0]))out.push(m[0]);}return out;};
  const ident=t=>/^[a-z][a-z0-9_]*$/.test(t??"");
  function parse(source,context=null){
    const t=lex(source);if(!t)return [];
    function at(i,expected,depth){
      if(depth>8)return [];
      const out=[],tok=t[i];
      if(ident(tok))out.push({end:i+1,ast:{read:tok}});
      if(/^[0-9]+$/.test(tok??""))out.push({end:i+1,ast:{int:Number(tok)}});
      const close=tok==="{|"?"|}":(["{",".{"].includes(tok)?"}":null);
      if(close){
        if(t[i+1]===close)out.push({end:i+2,ast:tok==="{"&&expected!=="Record"?{map:[]}:{record:[]}});
        function fields(j,prev,kind){
          if(prev.length>=4)return;
          const entries=[];
          if(t[j]===":"&&ident(t[j+1]))entries.push({end:j+2,kind:"record",field:[t[j+1],{read:t[j+1]}]});
          if(ident(t[j])&&[":","=",":="].includes(t[j+1]))
            for(const x of at(j+2,null,depth+1))entries.push({end:x.end,kind:"record",field:[t[j],x.ast]});
          if(tok==="{"&&ident(t[j])&&t[j+1]==="=>")
            for(const x of at(j+2,null,depth+1))entries.push({end:x.end,kind:"map",field:[{read:t[j]},x.ast]});
          for(const x of entries){
            if(kind&&kind!==x.kind)continue;
            const next=[...prev,x.field];
            if(t[x.end]===close)out.push({end:x.end+1,ast:{[x.kind]:next}});
            if(t[x.end]===","){
              if(t[x.end+1]===close)out.push({end:x.end+2,ast:{[x.kind]:next}});
              else fields(x.end+1,next,x.kind);
            }
          }
        }
        fields(i+1,[],null);
      }
      if(tok==="(")for(const x of at(i+1,null,depth+1))if(t[x.end]===")")out.push({end:x.end+1,ast:x.ast});
      return out;
    }
    return at(0,context,0).filter(x=>x.end===t.length).map(x=>x.ast);
  }
  const ast=(s,c=null)=>{const p=parse(s,c);must(p.length===1,"not unique: "+s);return p[0];};
  const env={v:{record:[["x",{int:5}]]},r:{record:[["y",{int:8}]]},x:{int:5},y:{int:8}};
  function evaluate(a,trace){
    if(Object.hasOwn(a,"read")){if(!Object.hasOwn(env,a.read))throw Error("unbound");trace.push(a.read);return env[a.read];}
    if(Object.hasOwn(a,"int"))return a;
    if(a.record){
      const names=a.record.map(x=>x[0]);if(new Set(names).size!==names.length)throw Error("duplicate");
      return {record:a.record.map(([k,v])=>[k,evaluate(v,trace)]).sort(([a],[b])=>a<b?-1:a>b?1:0)};
    }
    if(a.map)return {map:a.map.map(([k,v])=>[evaluate(k,trace),evaluate(v,trace)])};
    throw Error("bad AST");
  }
  const wraps=[["{","}"],[".{","}"],["{|","|}"]];
  let aliases=0,nested=0,denials=0,keys=0;
  for(const [o,c] of wraps)for(const name of ["v","r","x","y"])for(const sep of [":","=",":="]){
    const capture=o+":"+name+c,explicit=o+name+sep+name+c;
    must(same(ast(capture),ast(explicit)),"capture lowering");
    const a=[],b=[];must(same(evaluate(ast(capture),a),evaluate(ast(explicit),b))&&same(a,[name])&&same(a,b),"capture effect");
    aliases++;
    for(const [oo,cc] of wraps){
      const n=ast(oo+"child:"+capture+cc),m=ast(oo+"child:"+explicit+cc);
      must(same(n,m),"nested shape");nested++;
    }
  }
  for(const s of ["{:v,:v}","{:v,v:5}","{:missing}","{v:{:missing}}"]){
    let err;try{evaluate(ast(s),[]);}catch(e){err=e.message;}must(["duplicate","unbound"].includes(err),"expected binding error");denials++;
  }
  for(const s of [":v","{v::v}","{v: :v}","{v:(:v)}","(:v)","(:,v)","{:v,v=>5}",".{v=>5}","{|v=>5|}","{:v,, :r}","{:v:5}",". {:v}"]){
    must(parse(s).length===0,"unexpected admission within restricted fragment "+s);denials++;
  }
  must(same(ast("{}", "Record"),ast(".{}")),"typed empty record");
  must(!same(ast("{}"),ast(".{}")),"anonymous Map confused with Record");
  must(same(evaluate(ast("{v:v}"),[]),evaluate(ast("{v:{x:5}}"),[])),"nested value");
  const trace=[];const args=["v","{:v}","{:r,:v}"].map(s=>evaluate(ast(s),trace));
  must(args.length===3&&same(trace,["v","v","r","v"]),"call arity/order");
  must(Object.hasOwn(ast("{v=>5}"),"map"),"arrow Map");
  const rawKeys=["v","x","x-y","x_y","X","x y","","é","e\u0301","a.b"];
  for(const k of rawKeys)for(const j of rawKeys){
    const valid=k!==j&&ident(k)&&ident(j);
    const result=(new Set([k,j]).size===2&&[k,j].every(ident))?[k,j].sort():null;
    must((result!==null)===valid,"key conversion");if(result)must(result.includes(k)&&result.includes(j),"lossy key conversion");keys++;
  }
  return {captureAliases:aliases,nestedAliases:nested,negativeCases:denials,keyDomainPairs:keys,loggingArgumentCount:args.length};
}
const captureChecks=captureReference();
if(JSON.stringify(captureChecks)!=="{\"captureAliases\":36,\"nestedAliases\":108,\"negativeCases\":16,\"keyDomainPairs\":100,\"loggingArgumentCount\":3}")throw Error('capture model drift');
console.log(JSON.stringify({scope:'restricted brace capture reference fragment; excluded syntax is not a language rejection; not compiler evidence',...captureChecks}));

// HOST_ONLY bounded normalized scalar call model. Not a parser, ownership proof, or guest receipt.
import test from "node:test";
import {readFileSync} from "node:fs";
function verify(contract) {
  const check=(b,m)=>{if(!b)throw Error(m)};
  const same=(a,b,m)=>check(JSON.stringify(a)===JSON.stringify(b),m+": "+JSON.stringify(a)+" != "+JSON.stringify(b));
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  function execute(formals,items,initial,mutable=true) {
    let next=0,named=false,x=initial;const slots=new Set(),plan=[],trace=[],args=Array(formals.length);
    const reject=reason=>({reject:reason,x,trace,invoked:false});
    for(const item of items){
      let slot;
      if(own(item,"label")){named=true;slot=formals.indexOf(item.label);if(slot<0)return reject("unknown_label");}
      else {if(named)return reject("positional_after_named");slot=next++;if(slot>=formals.length)return reject("too_many_arguments");}
      if(slots.has(slot))return reject("duplicate_label");
      if(!["literal","read","set","add","postinc","preinc","fail"].includes(item.op))return reject("unsupported_op");
      if(!mutable&&["set","add","postinc","preinc"].includes(item.op))return reject("immutable_place");
      slots.add(slot);plan.push(slot);
    }
    if(slots.size!==formals.length)return reject("missing_required");
    for(let i=0;i<items.length;i++){
      const item=items[i],old=x;trace.push(i);
      let value;
      switch(item.op){
        case "literal":value=item.value;break;
        case "read":value=x;break;
        case "set":x=item.value;value=x;break;
        case "add":x+=item.value;value=x;break;
        case "postinc":x++;value=old;break;
        case "preinc":x++;value=x;break;
        case "fail":return reject("runtime_failure");
      }
      args[plan[i]]=value;
    }
    return {args,x,trace,invoked:true};
  }
  check(contract.status==="TARGET_ONLY_NOT_EXECUTED","no promotion");
  check(Object.values(contract.backend_status).every(v=>v==="NOT_EXECUTED"),"no backend receipts");
  check(new Set(contract.cases.map(c=>c.id)).size===contract.cases.length,"unique IDs");
  let modeled=0,skipped=0,states=0,failures=0;
  for(const c of contract.cases){
    if(!c.items){skipped++;continue;}
    const got=execute(contract.formals,c.items,c.initial);
    if(c.reject){same([got.reject,got.x,got.trace,got.invoked],[c.reject,c.initial,[],false],c.id);}
    else {same({args:got.args,x:got.x},c.expected,c.id);same(got.trace,c.items.map((_,i)=>i),c.id+" trace");check(got.invoked,c.id+" invocation");}
    modeled++;
  }
  function permutations(xs){return xs.length===0?[[]]:xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>j!==i)).map(p=>[x,...p]));}
  const ops=[{op:"literal",value:7},{op:"read"},{op:"set",value:2},{op:"add",value:-3},{op:"postinc"},{op:"preinc"}];
  function vectors(n){return n===0?[[]]:vectors(n-1).flatMap(p=>ops.map(op=>[...p,op]));}
  for(let n=1;n<=4;n++){
    const formals=Array.from({length:n},(_,i)=>"p"+i);
    for(const order of permutations(formals)){
      for(let prefix=0;prefix<=n;prefix++){
        if(order.slice(0,prefix).some((s,i)=>s!==formals[i]))continue;
        for(const vector of vectors(n))for(const initial of [-2,0,5]){
          const items=vector.map((op,i)=>i<prefix?{...op}:{...op,label:order[i]});
          // Independent closed scalar transition table, then inverse permutation.
          let x=initial;const values=[];
          for(const op of vector){
            const transitions={literal:[x,7],read:[x,x],set:[2,2],add:[x-3,x-3],postinc:[x+1,x],preinc:[x+1,x+1]};
            const [after,out]=transitions[op.op];values.push(out);x=after;
          }
          const got=execute(formals,items,initial);
          same(got,{args:formals.map(f=>values[order.indexOf(f)]),x,trace:vector.map((_,i)=>i),invoked:true},"bounded order and value");
          states++;
        }
        // Later failure must retain earlier effects, skip suffix and callee.
        for(let k=0;k<n;k++){
          const items=order.map((label,i)=>({... (i===k?{op:"fail"}:{op:"add",value:1}),...(i<prefix?{}:{label})}));
          same(execute(formals,items,5),{reject:"runtime_failure",x:5+k,trace:Array.from({length:k+1},(_,i)=>i),invoked:false},"failure prefix");
          failures++;
        }
      }
    }
  }
  const invalid=[
    [[{op:"set",value:7,label:"a"},{op:"read",label:"a"}],"duplicate_label",true],
    [[{op:"set",value:7},{op:"read",label:"a"}],"duplicate_label",true],
    [[{op:"set",value:7,label:"a"},{op:"read",label:"z"}],"unknown_label",true],
    [[{op:"set",value:7,label:"a"},{op:"read"}],"positional_after_named",true],
    [[{op:"set",value:7}],"missing_required",true],
    [[{op:"literal",value:7},{op:"read"},{op:"read"}],"too_many_arguments",true],
    [[{op:"set",value:7},{op:"read"}],"immutable_place",false],
    [[{op:"set",value:7},{op:"invalid"}],"unsupported_op",true]
  ];
  for(const [items,reject,mutable] of invalid)same(execute(["a","b"],items,5,mutable),{reject,x:5,trace:[],invoked:false},"static rejection");
  return {modeled,unmodeled:skipped,states,failurePrefixes:failures,staticRejections:invalid.length};
}
const contract=JSON.parse(readFileSync(new URL("../conformance/colon-only-runtime-labels-arrow-mutation-v1.json",import.meta.url),"utf8"));
test("bounded scalar call order and fail-closed static binding (HOST_ONLY)",()=>console.log(verify(contract)));

function verifySurface(contract) {
  // Deliberately restricted reference grammar: scalar literals, x, explicit
  // mutations, equality, nested calls and lexical puns. Not the Atto parser.
  const same=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+": "+JSON.stringify(a)+" != "+JSON.stringify(b));};
  const fail=code=>{throw Error(code);};
  const reject=(fn,code)=>{try{fn();}catch(e){same(e.message,code,"diagnostic");return;}fail("accepted invalid "+code);};
  const ident=/^[A-Za-z_][A-Za-z_0-9]*$/;
  function parse(source,mutant="") {
    if(typeof source!=="string"||source.length>8192)fail("budget");
    const tokens=[];let at=0;
    while(at<source.length) {
      const rest=source.slice(at);
      const ws=/^\s+/.exec(rest);if(ws){at+=ws[0].length;continue;}
      if(rest.startsWith("//")){const end=rest.indexOf("\n");at+=end<0?rest.length:end;continue;}
      if(rest.startsWith("/*")){let d=1,j=2;while(d&&j<rest.length){if(rest.startsWith("/*",j)){d++;j+=2;}else if(rest.startsWith("*/",j)){d--;j+=2;}else j++;}if(d)fail("unterminated_comment");at+=j;continue;}
      const m=/^(?:[A-Za-z_][A-Za-z_0-9]*|[0-9]+|<-|\+=|-=|\+\+|--|==|!=|<=|>=|:=|[():,=<>+\-])/.exec(rest);
      if(!m)fail("unsupported_token");
      tokens.push(m[0]);at+=m[0].length;if(tokens.length>512)fail("budget");
    }
    let i=0;
    const peek=()=>tokens[i];
    const take=t=>peek()===t?(i++,true):false;
    const expect=t=>{if(!take(t))fail("expected_"+t);};
    const name=()=>{const t=peek();if(!ident.test(t??"")||t==="set")fail("expected_identifier");i++;return t;};
    const number=()=>{const sign=take("-")?-1:1,t=peek();if(!/^[0-9]+$/.test(t??""))fail("expected_number");i++;const n=sign*Number(t);if(!Number.isSafeInteger(n))fail("budget");return n;};
    function expression(depth) {
      if(depth>24)fail("budget");
      if(take("set")){
        if(take("++")){expect("x");return {op:"preinc"};}
        if(take("--")){expect("x");return {op:"predec"};}
        expect("x");
        if(take("<-"))return {op:"set",value:number()};
        if(take("+="))return {op:"add",value:number()};
        if(take("-="))return {op:"sub",value:number()};
        if(take("++"))return {op:"postinc"};
        if(take("--"))return {op:"postdec"};
        if(take("=")){if(mutant==="equals_mutation")return {op:"set",value:number()};fail("syntax_equals_mutation");}
        fail("unsupported_mutation");
      }
      let lhs;
      if(take("(")){lhs=expression(depth+1);expect(")");}
      else if(/^[0-9]+$/.test(peek()??"")||peek()==="-")lhs={op:"literal",value:number()};
      else {
        const n=name();
        if(peek()==="(")lhs={op:"call",name:n,items:callItems(depth+1)};
        else lhs=n==="x"?{op:"read"}:{op:"name",name:n};
      }
      if(take("<-"))fail("syntax_missing_set");
      if(take("=="))return {op:"eq",left:lhs,right:expression(depth+1)};
      if(take(":="))fail("unsupported_pair");
      return lhs;
    }
    function callItems(depth){
      if(depth>24)fail("budget");
      expect("(");const items=[];
      if(take(")"))return items;
      do {
        if(take(":")){const label=name();items.push({pun:label});}
        else if(ident.test(peek()??"")&&peek()!=="set"&&[":","="].includes(tokens[i+1])){
          const label=name(),sep=tokens[i++];
          if(mutant==="colon_only"&&sep==="=")fail("legacy_label_rejected");
          items.push({label,...expression(depth+1)});
        }else items.push(expression(depth+1));
        if(items.length>64)fail("budget");
        if(take(")"))return items;
        expect(",");
        if(take(")"))return items;
      }while(true);
    }
    const callee=name();
    const items=callItems(0);
    if(i!==tokens.length)fail("trailing_tokens");
    return {callee,items};
  }
  function bind(formals,items,mutant=""){
    const result=[],used=new Set();let prefix=0,named=false;
    for(const item of items){
      const label=item.label??item.pun;
      let slot;
      if(label!==undefined){named=true;slot=formals.indexOf(label);if(slot<0)fail("unknown_label");}
      else{if(named)fail("positional_after_named");slot=prefix++;if(slot>=formals.length)fail("too_many_arguments");}
      if(used.has(slot)&&mutant!=="allow_duplicate")fail("duplicate_label");
      used.add(slot);result.push(slot);
    }
    if(used.size!==formals.length)fail("missing_required");return result;
  }
  let fixtureChecks=0;
  for(const c of contract.cases){
    if(c.items){same(parse(c.call).items,c.items,c.id);fixtureChecks++;}
    else if(["syntax_equals_mutation","syntax_missing_set"].includes(c.reject)){reject(()=>parse(c.call),c.reject);fixtureChecks++;}
  }
  // Exhaustively vary separator masks independently of the permutation.
  let permutationsChecked=0;
  function permutations(xs){return xs.length?xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>i!==j)).map(p=>[x,...p])):[[]];}
  for(let n=1;n<=4;n++){
    const formals=Array.from({length:n},(_,i)=>"p"+i);
    for(const order of permutations(formals))for(let prefix=0;prefix<=n;prefix++){
      if(order.slice(0,prefix).some((x,i)=>x!==formals[i]))continue;
      for(let mask=0;mask<(1<<(n-prefix));mask++){
        const operands=order.map((label,i)=>i<prefix?`${i+1}`:`${label} /*gap*/ ${mask&(1<<(i-prefix))?"=":":"} ${i+1}`);
        const items=parse(`f(${operands.join(", ")})`).items;
        same(items,order.map((label,i)=>i<prefix?{op:"literal",value:i+1}:{label,op:"literal",value:i+1}),"separator mask");
        same(bind(formals,items),order.map(x=>formals.indexOf(x)),"source slot order");
        permutationsChecked++;
      }
    }
  }
  const positives=[
    ["f(a = g(b: 4), b: x)",[{label:"a",op:"call",name:"g",items:[{label:"b",op:"literal",value:4}]},{label:"b",op:"read"}]],
    ["f(x == 4, b = 5)",[{op:"eq",left:{op:"read"},right:{op:"literal",value:4}},{label:"b",op:"literal",value:5}]],
    ["f(a = x == 4, b: 5)",[{label:"a",op:"eq",left:{op:"read"},right:{op:"literal",value:4}},{label:"b",op:"literal",value:5}]],
    ["f(:a, b = 5)",[{pun:"a"},{label:"b",op:"literal",value:5}]],
    ["f(a /*outer /*inner*/ end*/ = 4, b: 5,)",[{label:"a",op:"literal",value:4},{label:"b",op:"literal",value:5}]],
    ["f(a = set x--, b: set --x)",[{label:"a",op:"postdec"},{label:"b",op:"predec"}]],
    ["f(a = set x -= 2, b: x)",[{label:"a",op:"sub",value:2},{label:"b",op:"read"}]],
    ["f(a = p, b: x)",[{label:"a",op:"name",name:"p"},{label:"b",op:"read"}]],
    ["f(a // gap\n = 4, b: 5)",[{label:"a",op:"literal",value:4},{label:"b",op:"literal",value:5}]]
  ];
  for(const [s,want] of positives)same(parse(s).items,want,s);
  const negatives=[
    ["f(a = set x = 4, b: 5)","syntax_equals_mutation"],
    ["f(a: set x = 4, b = 5)","syntax_equals_mutation"],
    ["f(set x = 4, x)","syntax_equals_mutation"],
    ["f(x <- 4, b: 5)","syntax_missing_set"],
    ["f(a:=4, b: 5)","unsupported_pair"],
    ["f(a: =4, b: 5)","expected_identifier"],
    ["f(a = :4, b: 5)","expected_identifier"],
    ["f(a = 4,, b: 5)","expected_identifier"],
    ["f(a = 4 /*", "unterminated_comment"]
  ];
  for(const [s,code] of negatives)reject(()=>parse(s),code);
  const invalidBindings=[
    ["f(a: 4, a = 5)","duplicate_label"],["f(a = 4, a: 5)","duplicate_label"],
    ["f(:a, a = 5)","duplicate_label"],["f(4, a = 5)","duplicate_label"],
    ["f(A = 4, b: 5)","unknown_label"],["f(a = 4, 5)","positional_after_named"],
    ["f(a = 4)","missing_required"]
  ];
  for(const [s,code] of invalidBindings)reject(()=>bind(["a","b"],parse(s).items),code);
  // Mutation tests: each deliberately broken rule must be caught by an oracle.
  let mutantsKilled=0;
  const kill=fn=>{let killed=false;try{fn();}catch{ killed=true; }if(!killed)fail("surviving_mutant");mutantsKilled++;};
  kill(()=>same(parse("f(a = 4, b: 5)","colon_only"),parse("f(a: 4, b: 5)"),"equals accepted"));
  kill(()=>reject(()=>parse("f(set x = 4, x)","equals_mutation"),"syntax_equals_mutation"));
  kill(()=>reject(()=>bind(["a","b"],parse("f(a: 4, a = 5, b: 6)").items,"allow_duplicate"),"duplicate_label"));
  return {fixtureChecks,permutationsChecked,positiveControls:positives.length,negativeControls:negatives.length,invalidBindings:invalidBindings.length,mutantsKilled};
}
test("restricted source-role and separator equivalence oracle (HOST_ONLY)",()=>console.log(verifySurface(contract)));

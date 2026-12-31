// Finite positive ontology IR candidate; not trusted facts, authorization, or full Ontology IR.
// The decoder accepts canonical ASCII bytes represented as a string; callers must bound raw byte acquisition.
function decode(text) {
  const bad=reason=>({status:"invalid",reason});
  const cap=reason=>({status:"indeterminate",reason});
  if(typeof text!=="string")return bad("input");
  if(text.length>65536)return cap("bytes");
  if(!/^[\x21-\x7e\n]+$/.test(text)||!text.endsWith("\n"))return bad("ascii or framing");
  const lines=text.slice(0,-1).split("\n");
  if(lines.shift()!=="ATTO-ONTOLOGY-FINITE/1")return bad("version");
  if(lines.length>512)return cap("records");
  const id=x=>typeof x==="string"&&/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,63}$/.test(x);
  const variable=x=>/^\?[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(x);
  const constants=new Map(),relations=new Map(),ruleIds=new Set(),facts=[],rules=[];
  const order=["C","R","F","Q"];
  let section=-1,prior="";
  const atom=(terms,env,head,ground)=>{
    if(!relations.has(terms[0]))return false;
    const sig=relations.get(terms[0]);
    if(terms.length!==sig.length+1)return false;
    for(let i=1;i<terms.length;i++){
      const term=terms[i],type=sig[i-1];
      if(variable(term)&&!ground){
        if(env.has(term)){if(env.get(term)!==type)return false;}
        else {if(head)return false;env.set(term,type);}
      }else if(!constants.has(term)||constants.get(term)!==type)return false;
    }
    return true;
  };
  for(const line of lines){
    if(line.length>1024)return cap("record bytes");
    const fields=line.split("|"),tag=fields.shift(),s=order.indexOf(tag);
    if(s<0||s<section||(s===section&&line<=prior))return bad("record order or duplicate");
    section=s;prior=line;
    if(!fields.every(x=>x.length>0))return bad("empty field");
    if(tag==="C"){
      if(fields.length!==2||!fields.every(id)||constants.has(fields[0]))return bad("constant");
      constants.set(fields[0],fields[1]);
    }else if(tag==="R"){
      if(fields.length>9)return cap("arity");
      if(!fields.every(id)||relations.has(fields[0])||fields.length<1)return bad("relation");
      relations.set(fields[0],fields.slice(1));
    }else if(tag==="F"){
      if(!atom(fields,new Map(),false,true))return bad("fact");
      facts.push(fields);
    }else{
      if(fields.length>10)return cap("body");
      if(fields.length<2||!id(fields[0])||ruleIds.has(fields[0]))return bad("rule");
      const [name,head,...body]=fields;
      const h=head.split(","),b=body.map(x=>x.split(",")),env=new Map();
      if(!b.every(x=>atom(x,env,false,false))||!atom(h,env,true,false))return bad("typed rule");
      ruleIds.add(name);rules.push({id:name,head:h,body:b});
    }
  }
  return {status:"complete",input:{constants:[...constants],relations:[...relations],facts,rules}};
}

function encode(input){
  const sort=xs=>xs.sort();
  return ["ATTO-ONTOLOGY-FINITE/1",...sort(input.constants.map(x=>["C",...x].join("|"))),...sort(input.relations.map(x=>["R",x[0],...x[1]].join("|"))),...sort(input.facts.map(x=>["F",...x].join("|"))),...sort(input.rules.map(r=>["Q",r.id,r.head.join(","),...r.body.map(a=>a.join(","))].join("|")))].join("\n")+"\n";
}

function verify(decode,encode){
  const assert=(ok,name)=>{if(!ok)throw Error(name);};
  const base="ATTO-ONTOLOGY-FINITE/1\nC|a|N\nC|b|N\nR|edge|N|N\nR|reach|N|N\nF|edge|a|b\nQ|base|reach,?x,?y|edge,?x,?y\n";
  const d=decode(base);assert(d.status==="complete","valid");assert(encode(d.input)===base,"round trip");
  const malformed=[base.replace("C|a|N","C|a|N\nC|a|Other"),base.replace("F|edge|a|b","F|edge|a|b\nF|edge|a|b"),base.replace("F|edge|a|b","F|edge|a|c"),base.replace("F|edge|a|b","F|edge|?x|b"),base.replace("reach,?x,?y","reach,?x,?z"),base.replace("N|N\nR|reach","N|Other\nR|reach"),base.replace("Q|base","Q|"),base.replace("\nC|a|N\nC|b|N","\nC|b|N\nC|a|N"),base.replaceAll("\n","\r\n"),base.slice(0,-1),base.replace("FINITE/1","FINITE/2"),base+"X|unknown\n",base.replace("C|a|N","C|a|N\n\n"),base.replace("C|a|N","C|á|N"),base.replace("Q|base|reach,?x,?y|edge,?x,?y","Q|base|reach,?x,?y|edge,?x,?y\nQ|base|reach,?x,?y|reach,?x,?y"),base.replace("R|edge|N|N","R|edge|N|N\nR|edge|N|Other")];
  for(const x of malformed)assert(decode(x).status==="invalid","reject "+JSON.stringify(x));
  const bounds=["x".repeat(65537),"ATTO-ONTOLOGY-FINITE/1\n"+"C|a|N\n".repeat(513),"ATTO-ONTOLOGY-FINITE/1\nC|"+"a".repeat(1025)+"|N\n","ATTO-ONTOLOGY-FINITE/1\nR|a|"+"N|".repeat(8)+"N\n","ATTO-ONTOLOGY-FINITE/1\nR|a\nQ|r|a|"+"a|".repeat(8)+"a\n"];
  for(const x of bounds)assert(decode(x).status==="indeterminate","bound");
  let roundtrips=0,permutations=0;
  for(let mask=0;mask<512;mask++){
    const input={constants:[["a","N"],["b","N"],["c","N"]],relations:[["e",["N","N"]],["r",["N","N"]]],facts:[],rules:[{id:"b",head:["r","?x","?y"],body:[["e","?x","?y"]]},{id:"t",head:["r","?x","?z"],body:[["r","?x","?y"],["e","?y","?z"]]}]};
    for(let i=0;i<9;i++)if(mask&(1<<i))input.facts.push(["e","abc"[Math.floor(i/3)],"abc"[i%3]]);
    const wire=encode(input),decoded=decode(wire);
    assert(decoded.status==="complete"&&encode(decoded.input)===wire,"graph roundtrip");roundtrips++;
    for(const k of ["constants","relations","facts","rules"])input[k].reverse();
    assert(encode(input)===wire,"permutation");permutations++;
  }
  return {roundtrips,permutations,malformed:malformed.length,bounds:bounds.length};
}

console.log(JSON.stringify(verify(decode,encode)));
export { decode, encode };

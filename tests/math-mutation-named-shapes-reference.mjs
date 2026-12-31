// Finite abstract reference only; no Atto compiler/guest execution.
function checkReference() {
  function assert(ok, msg) { if (!ok) throw Error(msg); }
  const low=-128n, high=127n;
  function step(old, rhs, op) {
    if(op==="/" && rhs===0n) return {value:old,error:"DivisionByZeroError",writes:0};
    const v=op==="+"?old+rhs:op==="-"?old-rhs:op==="*"?old*rhs:old/rhs;
    return v<low||v>high?{value:old,error:"ArithmeticOverflowError",writes:0}:{value:v,error:null,writes:1};
  }
  let arithmetic=0, rejected=0;
  for(let x=low;x<=high;x++) for(let y=low;y<=high;y++) for(const op of ["+","-","*","/"]){
    const r=step(x,y,op);
    let expected;
    if(op==="/"){
      if(y===0n) expected=null;
      else {const abs=n=>n<0n?-n:n; expected=(x<0n)!==(y<0n)?-(abs(x)/abs(y)):abs(x)/abs(y);}
    } else if(op==="+") expected=x+y;
    else if(op==="-") expected=x+(-y);
    else expected=x*y;
    const error=expected===null?"DivisionByZeroError":expected<low||expected>high?"ArithmeticOverflowError":null;
    assert(r.error===error && r.writes===(error?0:1) && r.value===(error?x:expected),"arithmetic model mismatch");
    arithmetic++; if(error) rejected++;
  }
  function shape(a,b){return a[1]===b[0]?[a[0],b[1]]:null;}
  let shapes=0, assignment=0;
  for(let r=1;r<=8;r++)for(let k=1;k<=8;k++)for(let s=1;s<=8;s++)for(let c=1;c<=8;c++){
    const a=[r,k], b=[s,c], result=shape(a,b);
    assert((result!==null)===(k===s),"shape check");
    if(result){assert(result[0]===r&&result[1]===c,"shape result"); if(c===k) assignment++;}
    shapes++;
  }
  function bind(args){
    const keys=["T","R","C"], out=new Map();let named=false,pos=0;
    for(const [key,value] of args){
      if(key!==null)named=true;else if(named)return null;
      const k=key===null?keys[pos++]:key;
      if(!keys.includes(k)||out.has(k))return null;
      if(k==="T"?value!=="f64":!Number.isSafeInteger(value)||value<1)return null;
      out.set(k,value);
    }
    return out.size===keys.length?JSON.stringify(keys.map(k=>out.get(k))):null;
  }
  const canonical=bind([[null,"f64"],[null,3],[null,4]]);
  assert(canonical!==null,"positional");
  let binding=0;
  for(const args of [
    [[null,"f64"],["R",3],["C",4]],
    [["T","f64"],["R",3],["C",4]],
    [["C",4],["T","f64"],["R",3]],
    [["R",3],["C",4],["T","f64"]],
  ]){assert(bind(args)===canonical,"identity");binding++;}
  for(const args of [
    [["T","f64"],[null,3],["C",4]],
    [[null,"f64"],["T","f64"],["R",3],["C",4]],
    [[null,"f64"],["rows",3],["C",4]],
    [[null,"f64"],["R",3],["C",0]],
    [[null,"f64"],["R",3],["C",4.5]],
    [[null,"f64"],["R",3]],
  ]){assert(bind(args)===null,"invalid binding");binding++;}
  return {arithmetic,rejected,shapes,assignment,binding};
}
console.log(JSON.stringify(checkReference()));

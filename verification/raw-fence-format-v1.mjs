// Candidate formatter fence selection; payload-only MODEL_ONLY, not a production formatter.
function chooseFence(payload, limit=32) {
  const quotes=["'",'"',"`"];
  const blocked=quotes.map(()=>new Set());
  for(let i=0;i<payload.length;){
    const q=quotes.indexOf(payload[i]);
    if(q<0){i++;continue;}
    let j=i+1;
    while(payload[j]==="|")j++;
    const n=j-i-1;
    if(n>=1&&n<=limit)blocked[q].add(n);
    i=j;
  }
  for(let n=1;n<=limit;n++)for(let q=0;q<quotes.length;q++){
    if(!blocked[q].has(n)){
      const p="|".repeat(n),d=quotes[q];
      return {quote:d,count:n,text:p+d+payload+d+p};
    }
  }
  return null;
}
function verify(){
  const alphabet=["'",'"',"`","|","\\","a","\n"];
  const quotes=alphabet.slice(0,3);
  let payloads=0,roundTrips=0,unrepresentable=0,mutantCaught=0;
  function check(payload,limit){
    const actual=chooseFence(payload,limit);
    let expected=null;
    for(let n=1;n<=limit&&!expected;n++)for(const q of quotes){
      const re=new RegExp(q+"\\|{"+n+"}(?!\\|)");
      if(!re.test(payload)){expected={quote:q,count:n};break;}
    }
    if(!expected){
      if(actual!==null)throw Error("saturated payload admitted");
      unrepresentable++;return;
    }
    if(!actual||actual.quote!==expected.quote||actual.count!==expected.count)throw Error("noncanonical selection");
    const {quote,count,text}=actual;
    const rest=text.slice(count+1);
    const close=rest.search(new RegExp(quote+"\\|{"+count+"}(?!\\|)"));
    if(close!==payload.length||rest.slice(0,close)!==payload||close+1+count!==rest.length)throw Error("round-trip failed");
    if(chooseFence(rest.slice(0,close),limit).text!==text)throw Error("not idempotent");
    if(payload.search(/'\|(?!\|)/)>=0)mutantCaught++;
    roundTrips++;
  }
  function visit(payload,left){
    payloads++;check(payload,1);check(payload,2);check(payload,3);
    if(left)for(const c of alphabet)visit(payload+c,left-1);
  }
  visit("",5);
  for(const payload of ["\r\né😀\\${x}", "x'|", '"||', "`|||", "x|||", "'|\"|`|"]){check(payload,32);}
  const saturated=quotes.flatMap(q=>Array.from({length:32},(_,i)=>q+"|".repeat(i+1)+"x")).join("");
  check(saturated,32);
  for(let n=1;n<=32;n++){
    const prefix=quotes.flatMap(q=>Array.from({length:n-1},(_,i)=>q+"|".repeat(i+1)+"x")).join("");
    check(prefix,32);
    if(chooseFence(prefix).count!==n)throw Error("fence boundary");
  }
  if(!unrepresentable||!mutantCaught)throw Error("vacuous controls");
  return {payloads,roundTrips,unrepresentable,mutantCaught};
}
console.log(JSON.stringify(verify()));

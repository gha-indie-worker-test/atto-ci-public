// Abstract reference trace oracle: not parser, runtime or guest execution.
function verifySendOrdering(){
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const directions=["forward","reverse"], outcomes=["success","payload-fail","copy-fail","endpoint-fail","closed","cancel","full-retry"];
  function trace(direction,outcome,fault=""){
    const events=[];
    const endpoint=()=>{events.push("endpoint");if(outcome==="endpoint-fail"){events.push("endpoint-fail");return false}return true};
    const prepare=()=>{events.push("payload");if(outcome==="payload-fail"){events.push("payload-fail");return false}if(outcome==="copy-fail"){events.push("copy-fail");return false}events.push("prepared");return true};
    if(direction==="reverse"&&!endpoint())return events;
    if(fault==="early-attempt")events.push("attempt");
    if(!prepare())return events;
    if(direction==="forward"&&!endpoint()){events.push("dispose");return events}
    events.push("attempt");
    if(outcome==="closed"||outcome==="cancel"){events.push(outcome,"dispose");return events}
    if(outcome==="full-retry"){events.push("pending","wake");if(fault==="repeat-copy")events.push("prepared");events.push("retry")}
    events.push("commit");if(fault==="late-copy")events.push("prepared");
    return events;
  }
  function expected(direction,outcome){
    const prefix=direction==="forward"?["payload","prepared","endpoint"]:["endpoint","payload","prepared"];
    if(outcome==="payload-fail")return direction==="forward"?["payload","payload-fail"]:["endpoint","payload","payload-fail"];
    if(outcome==="copy-fail")return direction==="forward"?["payload","copy-fail"]:["endpoint","payload","copy-fail"];
    if(outcome==="endpoint-fail")return direction==="forward"?["payload","prepared","endpoint","endpoint-fail","dispose"]:["endpoint","endpoint-fail"];
    const suffix=outcome==="closed"||outcome==="cancel"?["attempt",outcome,"dispose"]:outcome==="full-retry"?["attempt","pending","wake","retry","commit"]:["attempt","commit"];
    return [...prefix,...suffix];
  }
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let positive=0;for(const d of directions)for(const o of outcomes){assert(same(trace(d,o),expected(d,o)),`${d}/${o}`);positive++}
  const negative=[["forward","success","early-attempt"],["reverse","full-retry","repeat-copy"],["forward","success","late-copy"]];for(const [d,o,f] of negative)assert(!same(trace(d,o,f),expected(d,o)),`undetected ${f}`);
  return {positive,negativeDetected:negative.length,scope:"abstract trace model only"};
}
console.log(JSON.stringify(verifySendOrdering(),null,2));

// Bounded refinement model for temporary immediate bind-and-call.
// Candidate ownership policy: a successful receiver loan is held until
// temporary context teardown; successful ordinary owned args transfer on
// body entry. This is not proof of a runtime, parser, or cancellation ABI.
function verify() {
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function machine(order,arity,fail,mut=''){
    const events=[],meta=[],args=[];
    let receiver=false;
    const drop=(xs,kind)=>{for(const x of (mut==='forward-drop'?xs:xs.slice().reverse()))events.push('drop:'+kind+':'+x);xs.length=0;};
    const release=()=>{if(receiver){events.push('release:receiver');receiver=false;}};
    const finish=()=>{if(mut==='early-release')release();drop(args,'arg');drop(meta,'meta');release();return events;};
    if(mut==='bind-before-receiver')events.push('eval:meta:'+order[0]);
    events.push('eval:receiver');
    if(fail==='receiver'){events.push('fail:receiver');return finish();}
    receiver=true;
    for(const i of order){
      events.push('eval:meta:'+i);
      if(fail==='m'+i){events.push('fail:meta:'+i);if(mut==='args-after-bind-failure')events.push('eval:arg:0');return finish();}
      meta.push(i);
    }
    for(let j=0;j<3;j++)if(!order.includes(j))events.push('default:'+j);
    for(let i=0;i<arity;i++){
      events.push('eval:arg:'+i);
      if(fail==='a'+i){events.push('fail:arg:'+i);return finish();}
      args.push(i);
    }
    events.push('enter:body');
    for(const i of args)events.push('transfer:arg:'+i);
    if(mut!=='double-drop')args.length=0;
    events.push(fail==='body'?'fail:body':'return:body');
    return finish();
  }
  // Independent trace construction: successful acquisition prefix determines
  // exactly which resources are owned at each failure boundary.
  function oracle(order,arity,fail){
    const rev=(xs,kind)=>xs.slice().reverse().map(x=>'drop:'+kind+':'+x);
    if(fail==='receiver')return ['eval:receiver','fail:receiver'];
    const m=order.findIndex(i=>fail==='m'+i), allArgs=Array.from({length:arity},(_,i)=>i);
    const prefix=['eval:receiver',...order.slice(0,m<0?order.length:m+1).map(i=>'eval:meta:'+i)];
    if(m>=0)return [...prefix,'fail:meta:'+order[m],...rev(order.slice(0,m),'meta'),'release:receiver'];
    const defaults=[0,1,2].filter(j=>!order.includes(j)).map(j=>'default:'+j);
    const a=allArgs.findIndex(i=>fail==='a'+i);
    const call=[...prefix,...defaults,...allArgs.slice(0,a<0?arity:a+1).map(i=>'eval:arg:'+i)];
    if(a>=0)return [...call,'fail:arg:'+a,...rev(allArgs.slice(0,a),'arg'),...rev(order,'meta'),'release:receiver'];
    return [...call,'enter:body',...allArgs.map(i=>'transfer:arg:'+i),fail==='body'?'fail:body':'return:body',...rev(order,'meta'),'release:receiver'];
  }
  function* orders(prefix=[]){yield prefix;for(let j=0;j<3;j++)if(!prefix.includes(j))yield* orders([...prefix,j]);}
  const mutants=['forward-drop','early-release','bind-before-receiver','args-after-bind-failure','double-drop'];
  const killed=new Set();let cases=0,success=0,failures=0;
  for(const order of orders())for(let arity=0;arity<=5;arity++){
    const points=['receiver',...order.map(i=>'m'+i),...Array.from({length:arity},(_,i)=>'a'+i),'body','ok'];
    for(const fail of points){
      const want=oracle(order,arity,fail);
      if(!same(machine(order,arity,fail),want))throw Error(JSON.stringify([order,arity,fail]));
      for(const m of mutants)if(!killed.has(m)&&!same(machine(order,arity,fail,m),want))killed.add(m);
      cases++;if(fail==='ok')success++;else failures++;
    }
  }
  if(killed.size!==mutants.length||cases!==success+failures)throw Error('incomplete coverage');
  return {cases,success,failures,mutantsRejected:killed.size};
}
console.log(JSON.stringify(verify()));

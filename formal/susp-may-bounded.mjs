// Abstract source-free model; no compiler or runtime certification.
function verifyMaySuspend(){
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const aliases=['susp','suspends','⧖','∂'];
  const ops=['ready','pending','skipAwait','park'];
  const words=[[]];
  for(let n=1;n<=5;n++)for(const w of words.filter(w=>w.length===n-1))for(const op of ops)words.push([...w,op]);
  const initial=()=>({pc:0,phase:'running',owner:1,events:0,resumes:0,parks:0,cleanup:0,implicitAlloc:0,result:null});
  const admit=(marker,word,mutant)=>aliases.includes(marker)||(marker===null&&(mutant==='unmarked'||word.every(op=>op==='park')));
  function transitions(s,word,mutant){
    if(['done','cancelled'].includes(s.phase))return [];
    const out=[];
    const finish=(kind,delta)=>out.push([kind,{...s,...delta}]);
    finish('cancel',{phase:'cancelled',owner:0,cleanup:s.cleanup+1});
    if(s.phase==='explicit')finish('resume',{phase:'running',pc:s.pc+1,resumes:s.resumes+1});
    else if(s.phase==='transparent')finish('unpark',{phase:'running',pc:s.pc+1});
    else if(s.pc===word.length)finish('return',{phase:'done',owner:0,cleanup:s.cleanup+(mutant==='doubleCleanup'?2:1),result:42});
    else switch(word[s.pc]){
      case 'ready':finish('ready',{pc:s.pc+1,events:s.events+(mutant==='forcedYield'?1:0),implicitAlloc:s.implicitAlloc+(mutant==='implicitFuture'?1:0)});break;
      case 'skipAwait':finish('skipAwait',{pc:s.pc+1});break;
      case 'pending':finish('pending',{phase:'explicit',events:s.events+1,owner:mutant==='releaseTurn'?0:1});break;
      case 'park':finish('park',{phase:'transparent',parks:s.parks+1,events:s.events+(mutant==='countParking'?1:0)});break;
      default:throw Error('unknown operation');
    }
    return out;
  }
  function checkState(s,word){
    const terminal=['done','cancelled'].includes(s.phase);
    assert(s.owner===(terminal?0:1),'logical invocation ownership');
    assert(s.cleanup===(terminal?1:0),'exactly once cleanup');
    assert(s.implicitAlloc===0,'no implicit Future/task allocation in abstract model');
    assert(s.pc>=0&&s.pc<=word.length,'bounded program counter');
    assert(s.resumes<=s.events&&s.events-s.resumes<=1,'one pending continuation at most');
    assert(s.result===(s.phase==='done'?42:null),'declared result preserved');
    if(s.phase==='done'){
      assert(s.pc===word.length,'all operations before return');
      assert(s.events===word.filter(op=>op==='pending').length,'only pending awaits suspend');
      assert(s.resumes===s.events,'all explicit events resumed');
      assert(s.parks===word.filter(op=>op==='park').length,'transparent parks separate');
    }
  }
  function checkEdge(s,kind,t){
    assert(t.events-s.events===(kind==='pending'?1:0),'explicit event accounting');
    assert(t.resumes-s.resumes===(kind==='resume'?1:0),'resume accounting');
    assert(t.parks-s.parks===(kind==='park'?1:0),'parking accounting');
    if(kind==='resume')assert(s.phase==='explicit','resume only after pending await');
    if(kind==='unpark')assert(s.phase==='transparent','unpark only after transparent parking');
    assert(t.cleanup-s.cleanup===(['cancel','return'].includes(kind)?1:0),'cleanup transition');
  }
  function explore(marker,word,mutant){
    const expected=aliases.includes(marker)||(marker===null&&word.every(op=>op==='park'));
    const accepted=admit(marker,word,mutant);
    assert(accepted===expected,'static suspension-effect admission');
    if(!accepted)return {states:0,edges:0,rejected:1};
    let states=0,edges=0;const seen=new Set();const q=[{s:initial(),trace:[]}];
    while(q.length){
      const {s,trace}=q.shift();const key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);states++;
      try{
        checkState(s,word);
        const next=transitions(s,word,mutant);
        if(['done','cancelled'].includes(s.phase))assert(next.length===0,'terminal is absorbing');
        else assert(next.some(([kind])=>kind!=='cancel'),'nonterminal progress choice');
        for(const [kind,t] of next){edges++;checkEdge(s,kind,t);q.push({s:t,trace:[...trace,kind]});}
      }catch(e){throw Error(`${e.message}; marker=${marker}; word=${word.join(',')}; trace=${trace.join(',')}`);}
    }
    return {states,edges,rejected:0};
  }
  const markers=[...aliases,null,'#','▽'];
  const total={programs:0,states:0,edges:0,rejected:0};
  function add(a,b){for(const k of ['states','edges','rejected'])a[k]+=b[k]}
  for(const w of words){
    const reference=explore(aliases[0],w,null);
    for(const marker of markers){
      const result=explore(marker,w,null);total.programs++;add(total,result);
      if(aliases.includes(marker))assert(JSON.stringify(result)===JSON.stringify(reference),'alias transition parity');
    }
  }
  assert(words.length===1365&&total.programs===9555&&total.states===92922&&total.edges===87456&&total.rejected===4089,'bounded enumeration coverage drift');
  const mutants={forcedYield:['ready'],implicitFuture:['ready'],releaseTurn:['pending'],countParking:['park'],doubleCleanup:[],unmarked:['skipAwait']};
  const counterexamples={};
  for(const [mutant,word] of Object.entries(mutants)){
    try{explore(mutant==='unmarked'?null:'susp',word,mutant);}
    catch(e){counterexamples[mutant]=e.message;}
    assert(Object.hasOwn(counterexamples,mutant),'mutation not detected: '+mutant);
  }
  return {scope:'bounded abstract transition model; no compiler/runtime refinement or physical allocation proof',maxOperations:5,words:words.length,...total,counterexamples};
}
const result=verifyMaySuspend();
console.log(JSON.stringify(result,null,2));

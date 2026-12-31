// Abstract, source-free command-complete transition refinement.
function cancellationRefinement(){
 const ops=['borrow','release','suspend','requestCancel','endLoans','drop','finish','restart','wake:1:1','wake:1:2','wake:2:1','wake:2:2'];
 const init={epoch:1,serial:0,phase:'running',origin:null,loan:false,owned:true,held:true,drops:0};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const assert=(x,msg)=>{if(!x)throw Error(msg)};
 function project(s){
  if(s.phase==='closing')return {epoch:s.epoch,serial:s.serial,phase:s.origin,held:true};
  return {epoch:s.epoch,serial:s.serial,phase:s.phase,held:s.held};
 }
 // Expected observable transition depends on pre-state and command, never on
 // whether the concrete implementation actually changed its projection.
 function expectedProjection(s,op){
  const a=project(s);
  if(s.phase==='running'&&s.serial<2&&op==='suspend')return {...a,phase:'pending',serial:a.serial+1};
  if(s.phase==='pending'&&op===`wake:${s.epoch}:${s.serial}`)return {...a,phase:'running'};
  if(s.phase==='closing'&&!s.owned&&!s.loan&&op==='finish')return {...a,phase:'cancelled',held:false};
  if(s.phase==='cancelled'&&s.epoch<2&&op==='restart')return {epoch:a.epoch+1,serial:0,phase:'running',held:true};
  return a;
 }
 function step(s,op,m){
  const t={...s};
  if(m===`omit:${op}`||(m==='omit:wake'&&op.startsWith('wake:')))return t;
  switch(op){
   case 'borrow':if(s.phase==='running'&&!s.loan)t.loan=true;break;
   case 'release':if(s.phase==='running'&&s.loan)t.loan=false;break;
   case 'suspend':if(s.phase==='running'&&s.serial<2){t.serial++;t.phase='pending';}break;
   case 'requestCancel':
    if(['running','pending'].includes(s.phase)){t.origin=s.phase;t.phase='closing';if(m==='earlyTurnRelease')t.held=false;}
    break;
   case 'endLoans':if(s.phase==='closing')t.loan=false;break;
   case 'drop':
    if(s.phase==='closing'&&(!s.loan||m==='dropLiveLoan')&&(s.owned||m==='duplicateDrop')){t.owned=false;t.drops++;}
    break;
   case 'finish':
    if(s.phase==='closing'&&(!s.owned&&!s.loan||m==='finishBeforeDrop')){t.phase='cancelled';t.origin=null;t.held=false;}
    break;
   case 'restart':
    if((s.phase==='cancelled'||m==='earlyRestart'&&s.phase==='closing')&&s.epoch<2)return {...init,epoch:s.epoch+1};
    break;
   default:{
    const [_,ep,seq]=op.split(':');
    if((s.phase==='pending'||m==='wakeClosing'&&s.phase==='closing'&&s.origin==='pending')&&(Number(ep)===s.epoch||m==='ignoreEpoch')&&(Number(seq)===s.serial||m==='ignoreSerial')){
      t.phase='running';t.origin=null;
    }
   }
  }
  return t;
 }
 function check(s){
  assert(s.held===(s.phase!=='cancelled'),'turn retained until cleanup publication');
  assert(s.drops===(s.owned?0:1),'exactly one drop per incarnation');
  assert(!s.loan||s.owned,'no destruction under a live loan');
  if(s.phase==='cancelled')assert(!s.owned&&!s.loan,'terminal cleanup complete');
  if(['running','pending'].includes(s.phase))assert(s.owned&&s.drops===0,'active incarnation owns resource');
  assert(s.phase==='closing' ? ['running','pending'].includes(s.origin):s.origin===null,'closing origin valid');
 }
 function checkInternal(s,t,op){
  if(op==='borrow')assert(eq(t,{...s,loan:s.phase==='running'?true:s.loan}),'borrow command postcondition');
  if(op==='release')assert(eq(t,{...s,loan:s.phase==='running'?false:s.loan}),'release command postcondition');
  if(op==='requestCancel')assert(eq(t,['running','pending'].includes(s.phase)?{...s,origin:s.phase,phase:'closing'}:s),'cancellation request postcondition');
  if(op==='endLoans')assert(eq(t,{...s,loan:s.phase==='closing'?false:s.loan}),'end-loans command postcondition');
  if(op==='drop')assert(eq(t,s.phase==='closing'&&!s.loan&&s.owned?{...s,owned:false,drops:s.drops+1}:s),'drop command postcondition');
  if(s.phase==='closing'&&op.startsWith('wake:'))assert(eq(t,s),'wake after cancellation request is inert');
  if(s.phase==='cancelled'&&op!=='restart')assert(eq(s,t),'terminal incarnation absorbs events');
 }
 function explore(m){
  const seen=new Set(),q=[{s:init,trace:[]}];let states=0,edges=0,stutters=0,linearized=0;
  while(q.length){
   const {s,trace}=q.shift(),key=JSON.stringify(s);
   if(seen.has(key))continue;seen.add(key);states++;
   for(const op of ops){
    const t=step(s,op,m),a=project(s),b=project(t);edges++;
    try{
     check(s);check(t);
     checkInternal(s,t,op);
     assert(eq(expectedProjection(s,op),b),'command-complete abstract refinement mismatch');
     if(!eq(a,b))linearized++;else stutters++;
    }catch(e){throw Error(e.message+' trace='+[...trace,op].join(','));}
    if(!seen.has(JSON.stringify(t)))q.push({s:t,trace:[...trace,op]});
   }
  }
  return {states,edges,stutters,linearized};
 }
 const result=explore(null),counterexamples={};
 for(const m of ['earlyTurnRelease','dropLiveLoan','duplicateDrop','finishBeforeDrop','earlyRestart','wakeClosing','ignoreEpoch','ignoreSerial','omit:borrow','omit:release','omit:suspend','omit:requestCancel','omit:endLoans','omit:drop','omit:finish','omit:restart','omit:wake']){
  try{explore(m)}catch(e){counterexamples[m]=e.message}
  assert(Object.hasOwn(counterexamples,m),'undetected mutant '+m);
 }
 return {scope:'finite command-complete abstract cancellation refinement; two incarnations, two suspension tickets per incarnation, one admitted loan; no scheduler liveness or implementation proof',...result,counterexamples};
}
const result=cancellationRefinement();
const expected={"scope":"finite command-complete abstract cancellation refinement; two incarnations, two suspension tickets per incarnation, one admitted loan; no scheduler liveness or implementation proof","states":56,"edges":672,"stutters":643,"linearized":29,"counterexamples":{"earlyTurnRelease":"turn retained until cleanup publication trace=requestCancel","dropLiveLoan":"no destruction under a live loan trace=borrow,requestCancel,drop","duplicateDrop":"exactly one drop per incarnation trace=requestCancel,drop,drop","finishBeforeDrop":"terminal cleanup complete trace=requestCancel,finish","earlyRestart":"command-complete abstract refinement mismatch trace=requestCancel,restart","wakeClosing":"wake after cancellation request is inert trace=suspend,requestCancel,wake:1:1","ignoreEpoch":"command-complete abstract refinement mismatch trace=suspend,wake:2:1","ignoreSerial":"command-complete abstract refinement mismatch trace=suspend,wake:1:2","omit:borrow":"borrow command postcondition trace=borrow","omit:release":"release command postcondition trace=borrow,release","omit:suspend":"command-complete abstract refinement mismatch trace=suspend","omit:requestCancel":"cancellation request postcondition trace=requestCancel","omit:endLoans":"end-loans command postcondition trace=borrow,requestCancel,endLoans","omit:drop":"drop command postcondition trace=requestCancel,drop","omit:finish":"command-complete abstract refinement mismatch trace=requestCancel,drop,finish","omit:restart":"command-complete abstract refinement mismatch trace=requestCancel,drop,finish,restart","omit:wake":"command-complete abstract refinement mismatch trace=suspend,wake:1:1"}};
if(JSON.stringify(result)!==JSON.stringify(expected))throw Error('coverage or mutation drift');
console.log(JSON.stringify(result,null,2));

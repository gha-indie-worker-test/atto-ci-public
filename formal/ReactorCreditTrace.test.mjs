import test from 'node:test';
import {checkTrace} from './ReactorCreditTrace.mjs';
function controls(check) {
 const event=(action,id,bytes,generation=1)=>({action,id,bytes,generation});
 const mk=events=>({itemLimit:2,byteLimit:3,events:events.map((e,seq)=>({...e,seq}))});
 const a=event("admit","a",2),b=event("admit","b",1),c=event("cancel","a",2),d=event("retire","a",2),e=event("complete","b",1),f=event("retire","b",1),reject=event("reject","c",1);
 const good=[a,b,c,reject,d,e,f];
 const result=check(mk(good));
 if(result.status!=="valid"||result.peakBytes!==3||result.peakItems!==2||result.rejected!==1||result.terminal!==2)throw Error("positive");
 const byteOnly=[a,event("reject","b",2),c,d];
 const countOnly=[a,b,event("reject","c",1),c,d,e,f];
 for(const [events,limits] of [[byteOnly,{}],[countOnly,{byteLimit:10}],[ [a,c,d,event("admit","a",2,2),event("complete","a",2,2),event("retire","a",2,2)],{}]])if(check({...mk(events),...limits}).status!=="valid")throw Error("positive variants");
 const bad=[[a,b,c,event("admit","c",1),d,e,f],[a,d],[a,c,c,d],[a,c,event("retire","a",2,2)],[a,c],[a,c,d,a,c,d],[a,event("complete","a",1),d],[a,event("reject","b",1),c,d],[],[a,c,d,event("complete","a",2)],[a,c,d,event("admit","b",4)]];
 for(const trace of bad)if(check(mk(trace)).status!=="invalid")throw Error("mutation accepted");
 const wrongSeq=mk(good);wrongSeq.events[1].seq=0;
 if(check(wrongSeq).status!=="invalid"||check({...mk(good),itemLimit:0}).status!=="invalid")throw Error("malformed accepted");
 return {positive:4,negative:bad.length+2};
}
test('bounded credit lifecycle positive and negative controls',()=>console.log(JSON.stringify(controls(checkTrace))));

test('zero-byte records still occupy and retain an item credit',()=>{
 const trace=(actions)=>({itemLimit:1,byteLimit:3,events:actions.map(([action,id],seq)=>({action,id,bytes:0,generation:1,seq}))});
 const good=trace([['admit','a'],['cancel','a'],['reject','b'],['retire','a'],['admit','b'],['complete','b'],['retire','b']]);
 const result=checkTrace(good);
 if(result.status!=='valid'||result.peakBytes!==0||result.peakItems!==1||result.rejected!==1||result.terminal!==2)throw Error('zero-byte positive');
 const bad=trace([['admit','a'],['cancel','a'],['admit','b'],['retire','a'],['complete','b'],['retire','b']]);
 if(checkTrace(bad).status!=='invalid')throw Error('zero-byte count overflow accepted');
});

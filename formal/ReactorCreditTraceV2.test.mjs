import assert from 'node:assert/strict';
import {checkTraceV2 as check} from './ReactorCreditTraceV2.mjs';
const MAX='18446744073709551615';
const ev=(action,slot='a',generation='1',ticket='1',bytes=MAX,extra={})=>({action,slot,generation,ticket,bytes,...extra});
const close={action:'close'};
const finish=(slot='a',g='1',t='1',w=MAX)=>[ev('cancel',slot,g,t,w),ev('settle',slot,g,t,w,{quiet:true})];
const mk=(events,over={})=>({schema:'reactor-credit-v2',itemLimit:'2',byteLimit:MAX,events:events.map((e,seq)=>({...e,seq})),...over});
const a=ev('admit'), b=ev('admit','b','1','2','0');
const full=[a,b,ev('reject','c','1','3','1',{reason:'items'}),close,...finish(),...finish('b','1','2','0')];
let good=0,bad=0;
function yes(events,over={},verify=()=>{}){const r=check(mk(events,over));assert.equal(r.status,'valid',JSON.stringify(r));verify(r);good++;}
function no(events,over={}){const r=check(mk(events,over));assert.equal(r.status,'invalid',JSON.stringify(r));bad++;}
yes(full,{},r=>assert.deepEqual(r,{status:'valid',peakItems:'2',peakBytes:MAX,admits:2,settlements:2,rejects:1,closed:true}));
yes([a,ev('reject','b','1','2','1',{reason:'bytes'}),...finish()]);
yes([a,...finish(),ev('admit','a','2','2','1'),...finish('a','2','2','1')]);
yes([a,...finish(),ev('reject','a','1','2','0',{reason:'generation'}),ev('admit','a','3','2','0'),...finish('a','3','2','0')]);
yes([a,ev('reject','a','2','2','0',{reason:'busy'}),...finish()]);
yes([a,close,ev('reject','b','1','2','0',{reason:'closed'}),...finish()]);
yes([ev('admit','a','1','1','0'),...finish('a','1','1','0')],{byteLimit:'0'});
yes([ev('admit','a',MAX,'1','1'),...finish('a',MAX,'1','1')]);
for(const v of ['01','-1','+1','1e3','18446744073709551616',1,null,'',' 1'])no([ev('admit','a','1','1',v),...finish()]);
no([a,ev('admit','b','1','2','1'),...finish()]);
no([a,ev('admit','a','2','2','0'),...finish()]);
no([a,...finish(),ev('admit','a','1','2','0'),...finish('a','1','2','0')]);
no([a,...finish(),ev('admit','a','2','1','0'),...finish('a','2','1','0')]);
no([a,ev('settle','a','1','1',MAX,{quiet:true})]);
no([a,ev('cancel'),ev('settle','a','1','1',MAX,{quiet:false})]);
no([a,ev('cancel'),ev('settle','a','2','1',MAX,{quiet:true})]);
no([a,ev('cancel'),ev('settle','a','1','2',MAX,{quiet:true})]);
no([a,...finish(),finish()[1]]);
no([a,ev('cancel'),ev('complete'),finish()[1]]);
no([a,ev('cancel')]);
no([a,ev('reject','b','1','2','0',{reason:'bytes'}),...finish()]);
no([close,a,...finish()]);
no([a,close,close,...finish()]);
no([a,...finish()],{itemLimit:'0'});
no([a,...finish()],{byteLimit:'18446744073709551616'});
no([]);
const malformed=mk([a,...finish()]);malformed.events[1].seq=0;assert.equal(check(malformed).status,'invalid');bad++;
// Independent small-domain oracle: generate all choices of two-slot charge,
// cap and order; compare capacity predictions with the validator result.
let generated=0;
for(let ic=1;ic<=2;ic++)for(let bc=0;bc<=4;bc++)for(let x=0;x<=bc;x++)for(let y=0;y<=4;y++)for(const closeEarly of [false,true]){
 const fits=!closeEarly&&ic===2&&x+y<=bc;
 const reason=closeEarly?'closed':ic===1?'items':'bytes';
 const events=[ev('admit','a','1','1',String(x)),...(closeEarly?[close]:[]),ev(fits?'admit':'reject','b','1','2',String(y),fits?{}:{reason}),...finish('a','1','1',String(x)),...(fits?finish('b','1','2',String(y)):[])];
 const r=check(mk(events,{itemLimit:String(ic),byteLimit:String(bc)}));
 assert.equal(r.status,'valid',JSON.stringify(r));assert.equal(r.peakBytes,String(x+(fits?y:0)));assert.equal(r.admits,fits?2:1);generated++;
}
console.log(JSON.stringify({positive:good,negative:bad,generated}));

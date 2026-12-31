import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {request,createServer} from 'node:http';
import {once} from 'node:events';
import {encodeDelivery,decodeDelivery,createDeliveryServer,deliveryHttpClient} from './delivery-http.mjs';
import {TransactionalInbox} from './transactional-inbox.mjs';
import {signReceipt,verifyReceipt} from './receipt-auth.mjs';
import {keyId} from './anchor-rpc.mjs';
import {TransportGate} from './delivery-supervisor.mjs';
const msg={tenantId:'t',actor:'a',stateName:'main',opId:'one',ordinal:0,consumerId:'sink',payload:Buffer.from('5')};
const sender=generateKeyPairSync('ed25519'),consumer=generateKeyPairSync('ed25519');
const authorize=(kid,k)=>kid===keyId(sender.publicKey)&&k[0]==='t'&&k[1]==='a'&&k[5]==='sink'?sender.publicKey:null;
const clock=()=>100;
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return `http://127.0.0.1:${s.address().port}/v1/delivery`};
const close=async s=>{s.closeAllConnections();await new Promise(r=>s.close(r))};
const post=(url,b)=>new Promise((resolve,reject)=>{const req=request(url,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':b.length}},r=>{r.resume();r.on('end',()=>resolve(r.statusCode))});req.on('error',reject);req.end(b)});
test('actual HTTP sender authentication, receipt verification and replay deduplication',async()=>{
 const db=new DatabaseSync(':memory:');const inbox=new TransactionalInbox({db,tenantId:'t',consumerId:'sink',initialState:Buffer.from('0'),reduce:(s,p)=>Buffer.from(String(Number(s)+Number(p)))});
 const s=createDeliveryServer({authorize,clock,accept:m=>signReceipt(consumer.privateKey,inbox.accept(m))});try{
   const url=await listen(s),send=deliveryHttpClient({url,privateKey:sender.privateKey,clock});const a=await send(msg);assert.equal(verifyReceipt(consumer.publicKey,a),true);assert.equal(a.duplicate,false);
   const b=await send(msg);assert.equal(b.duplicate,true);assert.equal(inbox.readState().revision,1);assert.equal(inbox.readState().state.toString(),'5');
   await assert.rejects(send({...msg,actor:'other'}),/HTTP_REJECTED/);assert.equal(inbox.readState().revision,1);
   const other=generateKeyPairSync('ed25519');await assert.rejects(deliveryHttpClient({url,privateKey:other.privateKey,clock})(msg),/HTTP_REJECTED/);assert.equal(inbox.readState().revision,1);
 }finally{await close(s);db.close()}
});
test('modified payload, noncanonical JSON and expired requests rejected before effect',async()=>{
 let effects=0;const s=createDeliveryServer({authorize,clock:()=>105,accept:()=>{effects++;return {}}});try{
   const url=await listen(s),p=encodeDelivery(msg,sender.privateKey,{clock,lifetimeMs:5});assert.equal(await post(url,p),400);
   const a=JSON.parse(encodeDelivery(msg,sender.privateKey,{clock}));a[0][6]=Buffer.from('9').toString('base64');assert.equal(await post(url,Buffer.from(JSON.stringify(a))),400);
   assert.equal(await post(url,Buffer.concat([Buffer.from(' '),encodeDelivery(msg,sender.privateKey,{clock})])),400);assert.equal(effects,0);
 }finally{await close(s)}
});
test('actual socket timeout cannot return a late successful response',async()=>{
 let arrived=false;const s=createServer((req,res)=>{arrived=true;req.resume();req.on('end',()=>{})});try{const url=await listen(s),gate=new TransportGate({limit:1,timeoutMs:60}),send=deliveryHttpClient({url,privateKey:sender.privateKey,clock,timeoutMs:1000});await assert.rejects(gate.send(send,msg),/SEND_OUTCOME_UNKNOWN/);assert.equal(arrived,true);await new Promise(r=>setImmediate(r));assert.equal(gate.active,0)}finally{await close(s)}
});
test('server backpressure rejects second body while first remains incomplete',async()=>{
 const s=createDeliveryServer({authorize,clock,maxActive:1,bodyTimeoutMs:500,accept:()=>({})});let partial;try{const url=await listen(s);const entered=once(s,'request');partial=request(url,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':100}});partial.on('error',()=>{});partial.write('[');await entered;
 assert.equal(await post(url,encodeDelivery(msg,sender.privateKey,{clock})),503);
 }finally{partial?.destroy();await close(s)}
});
test('strict endpoints, body limits and binary payload bounds',async()=>{
 assert.throws(()=>deliveryHttpClient({url:'http://example.com/v1/delivery',privateKey:sender.privateKey}),/HTTP_CLIENT_CONFIG/);
 assert.throws(()=>deliveryHttpClient({url:'http://127.0.0.1/v1/delivery?x=1',privateKey:sender.privateKey}),/HTTP_CLIENT_CONFIG/);
 assert.throws(()=>encodeDelivery({...msg,payload:Buffer.alloc(1048577)},sender.privateKey,{clock}),/INVALID_ENVELOPE/);
 const p=encodeDelivery({...msg,payload:Buffer.alloc(1048576,255)},sender.privateKey,{clock});assert.equal(decodeDelivery(p,{authorize,clock}).payload.length,1048576);
 const s=createDeliveryServer({authorize,clock,accept:()=>({})});try{assert.equal(await post(await listen(s),Buffer.alloc(1400001)),413)}finally{await close(s)}
});

// Host reference: explicit trusted endpoint; signed sender message and bounded
// HTTP framing. Plain HTTP is loopback-only; deploy HTTPS for confidentiality.
import {createServer,request} from 'node:http';
import {performance} from 'node:perf_hooks';
import {request as tlsRequest} from 'node:https';
import {sign,verify,randomBytes} from 'node:crypto';
import {keyId} from './anchor-rpc.mjs';
import {envelope} from './transactional-inbox.mjs';
const MAX_REQUEST=1400000,MAX_RESPONSE=16384;
const wire=x=>Buffer.from(JSON.stringify(x));
const fail=c=>{throw Error(c)};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const parse=(b,max)=>{if(!Buffer.isBuffer(b)||b.length>max)fail('HTTP_WIRE_LIMIT');let v;try{v=JSON.parse(b.toString('utf8'))}catch{fail('HTTP_JSON')};if(!wire(v).equals(b))fail('HTTP_NONCANONICAL');return v};
export function encodeDelivery(message,key,{clock=Date.now,lifetimeMs=30000}={}){
 const {key:identity,payload}=envelope(message),t=clock();
 if(!uint(t)||!uint(lifetimeMs)||lifetimeMs<1||lifetimeMs>30000||t>Number.MAX_SAFE_INTEGER-lifetimeMs||key?.type!=='private')fail('HTTP_AUTH_CONFIG');
 const body=['atto.delivery.http.v1',keyId(key),randomBytes(32).toString('hex'),t,t+lifetimeMs,identity,payload.toString('base64')];
 const packet=wire([body,sign(null,wire(body),key).toString('base64')]);if(packet.length>MAX_REQUEST)fail('HTTP_WIRE_LIMIT');return packet;
}
export function decodeDelivery(packet,{authorize,clock=Date.now}){
 const a=parse(packet,MAX_REQUEST);if(!Array.isArray(a)||a.length!==2||!Array.isArray(a[0])||a[0].length!==7)fail('HTTP_ENVELOPE');
 const [body,sig]=a,[domain,kid,nonce,issued,expires,k,b64]=body;
 if(domain!=='atto.delivery.http.v1'||typeof kid!=='string'||!/^[0-9a-f]{64}$/.test(kid)||typeof nonce!=='string'||!/^[0-9a-f]{64}$/.test(nonce)||!uint(issued)||!uint(expires)||expires<issued||expires-issued>30000||!Array.isArray(k)||k.length!==6||typeof b64!=='string'||b64.length>1398104||typeof sig!=='string'||sig.length!==88)fail('HTTP_ENVELOPE');
 const payload=Buffer.from(b64,'base64');if(payload.toString('base64')!==b64)fail('HTTP_PAYLOAD');
 const [tenantId,actor,stateName,opId,ordinal,consumerId]=k,m={tenantId,actor,stateName,opId,ordinal,consumerId,payload};envelope(m);
 const pub=authorize(kid,Object.freeze([...k]));const s=Buffer.from(sig,'base64');
 if(pub?.type!=='public'||keyId(pub)!==kid||s.length!==64||s.toString('base64')!==sig||!verify(null,wire(body),pub,s))fail('HTTP_AUTH_DENIED');
 const now=clock();if(!uint(now)||now<issued||now>=expires)fail('HTTP_EXPIRED');return m;
}
// Trusted synchronous authorization and consumer reducer. No queue: reject
// excess in-flight bodies before reading them. One absolute body deadline.
export function createDeliveryServer({authorize,accept,clock=Date.now,maxActive=8,bodyTimeoutMs=1000}){
 if(typeof authorize!=='function'||typeof accept!=='function'||!uint(maxActive)||maxActive<1||maxActive>64||!uint(bodyTimeoutMs)||bodyTimeoutMs<1||bodyTimeoutMs>30000)fail('HTTP_SERVER_CONFIG');
 let active=0;
 const server=createServer({maxHeaderSize:8192,requestTimeout:bodyTimeoutMs,headersTimeout:bodyTimeoutMs},(req,res)=>{
   const reject=(status)=>{res.writeHead(status,{'Connection':'close','Content-Length':'0'});res.end();res.once('finish',()=>{if(!req.complete)req.destroy()});req.resume()};
   if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)){reject(403);return}
   if(req.method!=='POST'||req.url!=='/v1/delivery'||req.headers['content-type']!=='application/json'){reject(400);return}
   if(active>=maxActive){reject(503);return}
   const n=Number(req.headers['content-length']);if(!uint(n)||n<1||n>MAX_REQUEST||req.headers['transfer-encoding']){reject(413);return}
   active++;const deadline=performance.now()+bodyTimeoutMs;let settled=false,total=0;const chunks=[];
   const finish=()=>{if(!settled){settled=true;active--;clearTimeout(timer)}};
   const timer=setTimeout(()=>{finish();req.destroy()},bodyTimeoutMs);
   req.on('error',finish);req.on('aborted',finish);res.on('close',finish);
   req.on('data',b=>{if(settled)return;total+=b.length;if(total>n){finish();req.destroy();return}chunks.push(b)});
   req.on('end',()=>{if(settled)return;try{
      if(performance.now()>=deadline)fail('HTTP_BODY_DEADLINE');if(total!==n)fail('HTTP_TRUNCATED');const m=decodeDelivery(Buffer.concat(chunks,total),{authorize,clock});
      const r=accept(m);if(!r||typeof r.then==='function')fail('HTTP_SYNC_ACCEPT_REQUIRED');const b=wire(r);if(b.length>MAX_RESPONSE)fail('HTTP_RESPONSE_LIMIT');
      res.writeHead(200,{'Content-Type':'application/json','Content-Length':b.length,'Connection':'close'});res.end(b);
   }catch{reject(400)}finally{finish()}});
 });
 server.maxConnections=maxActive+8;server.keepAliveTimeout=1;
 return server;
}
export function deliveryHttpClient({url,privateKey,clock=Date.now,lifetimeMs=30000,timeoutMs=1000}){
 const u=new URL(url);if(u.pathname!=='/v1/delivery'||u.username||u.password||u.search||u.hash||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','[::1]'].includes(u.hostname)))||!uint(timeoutMs)||timeoutMs<1||timeoutMs>30000)fail('HTTP_CLIENT_CONFIG');
 return (message,signal)=>new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(Error('HTTP_ABORTED'));return}
   let packet;try{packet=encodeDelivery(message,privateKey,{clock,lifetimeMs})}catch(e){reject(e);return}
   let settled=false;const controller=new AbortController(),deadline=performance.now()+timeoutMs;
   const done=(err,v)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);if(err)reject(err);else if(performance.now()>=deadline||signal?.aborted){controller.abort();reject(Error('HTTP_OUTCOME_UNKNOWN'))}else resolve(v)};
   const cancel=()=>{controller.abort();done(Error('HTTP_OUTCOME_UNKNOWN'))};const timer=setTimeout(cancel,timeoutMs);signal?.addEventListener('abort',cancel,{once:true});
   try{const req=(u.protocol==='https:'?tlsRequest:request)(u,{method:'POST',agent:false,signal:controller.signal,headers:{'Content-Type':'application/json','Content-Length':packet.length,'Connection':'close'},maxHeaderSize:8192},res=>{
     if(res.statusCode!==200||res.headers['content-type']!=='application/json'){res.destroy();done(Error('HTTP_REJECTED'));return}
     const n=Number(res.headers['content-length']);if(!uint(n)||n<1||n>MAX_RESPONSE||res.headers['transfer-encoding']){res.destroy();done(Error('HTTP_RESPONSE_LIMIT'));return}
     let total=0;const chunks=[];res.on('data',b=>{total+=b.length;if(total>n){res.destroy();done(Error('HTTP_RESPONSE_LIMIT'))}else chunks.push(b)});res.on('aborted',()=>done(Error('HTTP_OUTCOME_UNKNOWN')));res.on('error',e=>done(e));res.on('end',()=>{try{if(total!==n)fail('HTTP_TRUNCATED');done(null,parse(Buffer.concat(chunks,total),MAX_RESPONSE))}catch(e){done(e)}});
   });req.on('error',e=>done(e));req.end(packet)}catch(e){done(e)}
 });
}

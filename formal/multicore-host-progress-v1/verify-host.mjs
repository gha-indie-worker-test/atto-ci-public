// Host-only Node worker and TCP progress test; not Atto compiler certification.
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import net from 'node:net';
const cpu = `const {parentPort,workerData,threadId}=require('node:worker_threads');
const a=new Int32Array(workerData.buf), i=workerData.i;
Atomics.store(a,1+i,1); parentPort.postMessage(threadId);
let x=1; while(!Atomics.load(a,0)) {
 for(let j=0;j<8192;j++) x=Math.imul(x^j,1664525)+1013904223|0;
 Atomics.add(a,1+workerData.n+i,1);
} Atomics.store(a,1+i,0); parentPort.postMessage(x);`;
const control = `const {parentPort}=require('node:worker_threads');parentPort.on('message',m=>parentPort.postMessage(m));`;
async function round(n) {
 const a=new Int32Array(new SharedArrayBuffer(4*(1+2*n)));
 const workers=[]; let server, socket;
 const start=performance.now();
 try {
  const ready=[];
  for(let i=0;i<n;i++){
   const w=new Worker(cpu,{eval:true,workerData:{buf:a.buffer,i,n}});workers.push(w);ready.push(once(w,'message'));
  }
  const c=new Worker(control,{eval:true});workers.push(c);
  const ids=(await Promise.all(ready)).map(([id])=>id);
  assert.equal(new Set(ids).size,n);
  const active=()=>{for(let i=0;i<n;i++)assert.equal(Atomics.load(a,1+i),1);};active();
  const before=Array.from({length:n},(_,i)=>Atomics.load(a,1+n+i));
  server=net.createServer(s=>s.end('io-ok'));server.listen(0,'127.0.0.1');await once(server,'listening');
  const pong=once(c,'message');c.postMessage('control-ok');
  socket=net.createConnection({host:'127.0.0.1',port:server.address().port});
  let body='';socket.setEncoding('utf8');socket.on('data',v=>body+=v);
  await once(socket,'end');assert.equal(body,'io-ok');assert.deepEqual(await pong,['control-ok']);
  // Test eventual progress within a generous watchdog, not a 5 ms OS scheduling bound.
  // Never reset the baseline or retry a failed round.
  const deadline=performance.now()+2000;
  const pending=()=>Array.from({length:n},(_,i)=>i).filter(i=>Atomics.load(a,1+n+i)===before[i]);
  while(pending().length&&performance.now()<deadline){active();await new Promise(resolve=>setTimeout(resolve,5));}
  active();assert.deepEqual(pending(),[], 'CPU workers failed to progress before watchdog');
  return performance.now()-start;
 } finally {
  Atomics.store(a,0,1);socket?.destroy();server?.close();await Promise.all(workers.map(w=>w.terminate()));
 }
}
const watchdog=setTimeout(()=>{console.error('host watchdog expired');process.exit(1)},30000);
try {
 const results=[];for(const n of [2,4])for(let i=0;i<5;i++)results.push({workers:n,ms:await round(n)});
 console.log(JSON.stringify({hostOnly:true,rounds:results.length,results}));
} finally {clearTimeout(watchdog);}

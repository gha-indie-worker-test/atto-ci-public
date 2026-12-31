// Trusted executable, no shell. The worker is a directly spawned child; it
// must not spawn descendants. Capacity is released ONLY at child close.
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';
const fail=c=>{throw Error(c)};
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
export class IsolatedTransport {
  #entry;#limit;#timeout;#max;#children=new Set();#closed=false;
  constructor({entry,limit=4,timeoutMs=1000,maxBytes=1048576}){
    if(typeof entry!=='string'||!entry.startsWith('/')||!integer(limit,1,64)||!integer(timeoutMs,1,30000)||!integer(maxBytes,1,4194304))fail('INVALID_ISOLATION_CONFIG');
    this.#entry=entry;this.#limit=limit;this.#timeout=timeoutMs;this.#max=maxBytes;
  }
  get active(){return this.#children.size}
  get available(){return !this.#closed&&this.active<this.#limit}
  stop(){this.#closed=true;for(const child of this.#children)child.kill('SIGKILL')}
  async send(request,signal){
    if(signal?.aborted||this.#closed)fail('SEND_CANCELLED');
    if(!this.available)fail('TRANSPORT_BACKPRESSURE');
    if(!Buffer.isBuffer(request)||request.length>this.#max)fail('INVALID_REQUEST_BYTES');
    const input=Buffer.from(request),deadline=performance.now()+this.#timeout;
    const child=spawn(process.execPath,[this.#entry],{stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH??''}});
    this.#children.add(child);
    return new Promise((resolve,reject)=>{
      let reason=null,bytes=0,chunks=[];
      const kill=code=>{reason??=code;child.kill('SIGKILL');};
      const cancel=()=>kill('SEND_OUTCOME_UNKNOWN');
      const timer=setTimeout(cancel,this.#timeout);
      signal?.addEventListener('abort',cancel,{once:true});
      child.stdout.on('data',b=>{if(reason)return;if(b.length>this.#max-bytes){chunks=[];kill('RESPONSE_LIMIT');return}bytes+=b.length;chunks.push(b)});
      child.stdin.on('error',()=>kill('SEND_OUTCOME_UNKNOWN'));
      child.on('error',()=>kill('SEND_OUTCOME_UNKNOWN'));
      child.once('close',(code,sig)=>{
        clearTimeout(timer);signal?.removeEventListener('abort',cancel);this.#children.delete(child);
        if(reason||code!==0||sig||signal?.aborted||this.#closed||performance.now()>=deadline)reject(Error(reason??'SEND_OUTCOME_UNKNOWN'));
        else resolve(Buffer.concat(chunks,bytes));
      });
      if(signal?.aborted||this.#closed)cancel();
      child.stdin.end(input);
    });
  }
}
// Deterministic, bounded exponential backoff with injected jitter source.
// Scheduling is advisory, never changes provider leases or receipt semantics.
export class RetrySchedule {
  #base;#cap;#limit;#clock;#random;#rows=new Map();#last=0;
  constructor({baseMs=100,capMs=30000,maxRoutes=256,clock=()=>performance.now(),random=Math.random}={}){
    if(!integer(baseMs,1,86400000)||!integer(capMs,baseMs,86400000)||!integer(maxRoutes,1,256)||typeof clock!=='function'||typeof random!=='function')fail('INVALID_RETRY_CONFIG');
    this.#base=baseMs;this.#cap=capMs;this.#limit=maxRoutes;this.#clock=clock;this.#random=random;
  }
  #now(){const n=this.#clock();if(!Number.isFinite(n)||n<this.#last||n>Number.MAX_SAFE_INTEGER-this.#cap)fail('CLOCK_REGRESSION');this.#last=n;return n}
  #key(k){if(typeof k!=='string'||!k||Buffer.byteLength(k)>512)fail('INVALID_RETRY_ROUTE');return k}
  ready(k){k=this.#key(k);const now=this.#now();return now>=(this.#rows.get(k)?.due??0)}
  failed(k){k=this.#key(k);const now=this.#now();const old=this.#rows.get(k);if(!old&&this.#rows.size>=this.#limit)fail('RETRY_BACKPRESSURE');const attempt=Math.min((old?.attempt??0)+1,32),max=Math.min(this.#cap,this.#base*2**(attempt-1)),r=this.#random();if(!Number.isFinite(r)||r<0||r>=1)fail('INVALID_JITTER');const delay=Math.floor(max/2+r*(max-Math.floor(max/2)))||1;const due=now+delay;this.#rows.set(k,{attempt,due});return {attempt,delay,due}}
  succeeded(k){this.#rows.delete(this.#key(k))}
}

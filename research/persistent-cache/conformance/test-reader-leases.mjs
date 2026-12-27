import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {fixture} from './fixture.mjs';
const worker=fileURLToPath(new URL('./worker.mjs',import.meta.url));
const reader=fileURLToPath(new URL('./reader-lease-worker.mjs',import.meta.url));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'atto-leases-'));
const lock=path.join(root,'.lock');
const budget=fixture(1).record.length+fixture(2).record.length-1;
let checks=0;const active=new Set();
function check(v){assert.ok(v);checks++;}
function call(mode,op,n,b=budget){return spawnSync('flock',[mode,'--nonblock','--no-fork',lock,process.execPath,worker,root,op,String(n),String(b)],{encoding:'utf8',timeout:5000});}
function put(n){const p=call('--exclusive','put',n);assert.equal(p.status,0,p.stderr);check(JSON.parse(p.stdout)===true);}
function get(n){const p=call('--shared','get',n);assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);}
async function lease(n){
 const p=spawn('flock',['--shared','--no-fork',lock,process.execPath,reader,root,String(n)],{stdio:['pipe','pipe','pipe']});active.add(p);
 await new Promise((resolve,reject)=>{let out='';const timer=setTimeout(()=>reject(Error('lease readiness timeout')),5000);p.stdout.on('data',d=>{out+=d;if(out.includes('READY\n')){clearTimeout(timer);resolve();}});p.on('error',e=>{clearTimeout(timer);reject(e);});p.on('exit',c=>{clearTimeout(timer);reject(Error('reader exited '+c));});});return p;
}
async function release(p,kill){const done=once(p,'exit');if(kill)p.kill('SIGKILL');else p.stdin.end();const [status,signal]=await done;active.delete(p);check(kill?signal==='SIGKILL':status===0);}
try{
 for(let i=0;i<8;i++){
  put(1);const a=await lease(1),b=await lease(1);check(get(1)===fixture(1).artifact.toString('hex'));
  check(call('--exclusive','put',2).status===1);check(get(1)!==null);
  await release(a,i%2===0);check(call('--exclusive','put',2).status===1);
  await release(b,i%2!==0);put(2);check(get(1)===null);check(get(2)===fixture(2).artifact.toString('hex'));
  const size=fs.readdirSync(root).filter(n=>n.endsWith('.record')||n.startsWith('.stage-')).reduce((s,n)=>s+fs.statSync(path.join(root,n)).size,0);check(size<=budget);
 }
 console.log(JSON.stringify({checks,rounds:8,overlappingReaders:16,blockedWriters:16,forcedReaderDeaths:8}));
}finally{for(const p of active)p.kill('SIGKILL');fs.rmSync(root,{recursive:true,force:true});}

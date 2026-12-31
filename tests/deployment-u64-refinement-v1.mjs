// Synthetic host arithmetic differential; never Atto compiler or guest evidence.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const dir=mkdtempSync(join(tmpdir(),'atto-deployment-u64-'));
const max=(1n<<64n)-1n;
const c=`#include <stdint.h>
int admit(uint64_t cap,uint64_t live,uint64_t a,uint64_t b,uint64_t epoch,uint64_t expected,int authorized,int compatible){
 return authorized && compatible && epoch==expected && epoch!=UINT64_MAX && live<=cap && a<=cap-live && b<=cap-live-a;
}
#ifndef WASM
#include <stdio.h>
#include <inttypes.h>
int main(void){uint64_t c,l,a,b,e,x;int u,v;int n;
 while((n=scanf("%" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %d %d",&c,&l,&a,&b,&e,&x,&u,&v))==8)
  printf("%d\\n",admit(c,l,a,b,e,x,u,v));
 return n==EOF && !ferror(stdin)?0:1;
}
#endif
`;
const java=`import java.io.*;
public class Admission {
 static boolean le(long a,long b){return Long.compareUnsigned(a,b)<=0;}
 static boolean admit(long c,long l,long a,long b,long e,long x,boolean u,boolean v){
  return u && v && e==x && e!=-1L && le(l,c) && le(a,c-l) && le(b,c-l-a);
 }
 public static void main(String[] args)throws Exception{
  var in=new BufferedReader(new InputStreamReader(System.in)); String line;
  while((line=in.readLine())!=null){var s=line.split(" "); if(s.length!=8)throw new IllegalArgumentException();
   long[] n=new long[6];for(int i=0;i<6;i++)n[i]=Long.parseUnsignedLong(s[i]);
   System.out.println(admit(n[0],n[1],n[2],n[3],n[4],n[5],s[6].equals("1"),s[7].equals("1"))?1:0);
  }
 }
}`;
function run(cmd,args,input){const p=spawnSync(cmd,args,{cwd:dir,input,encoding:'utf8',timeout:60000,maxBuffer:4<<20});assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,0,`${cmd}: ${p.stderr}`);return p.stdout;}
function oracle([c,l,a,b,e,x,u,v]){return Number(u===1n&&v===1n&&e===x&&e<max&&l+a+b<=c);}
let seed=0x4d595df4d0f33173n;
function rnd(){seed=(seed*6364136223846793005n+1442695040888963407n)&max;return seed;}
const rows=[];
function row(c,l,a,b,e=1n,x=e,u=1n,v=1n){rows.push([c,l,a,b,e,x,u,v]);}
const bounds=[0n,1n,2n,(1n<<63n)-1n,1n<<63n,max-1n,max];
for(const c of bounds)for(const l of bounds)for(const a of bounds)for(const b of bounds)row(c,l,a,b);
for(let i=0;i<4096;i++){
 const c=rnd(),l=rnd()%(c+1n),a=rnd()%(c-l+1n),remaining=c-l-a;
 row(c,l,a,i%2===0?remaining:remaining+1n<=max?remaining+1n:max);
 row(rnd(),rnd(),rnd(),rnd());
}
for(const e of bounds)for(const x of bounds)for(const u of [0n,1n])for(const v of [0n,1n])row(max,0n,1n,2n,e,x,u,v);
const expected=rows.map(oracle);const input=rows.map(r=>r.join(' ')).join('\n')+'\n';
const mutants=[
 ([c,l,a,b,e,x,u,v])=>Number(u===1n&&v===1n&&e===x&&e<max&&((l+a+b)&max)<=c),
 ([c,l,a,b,e,x,u,v])=>Number(u===1n&&v===1n&&e===x&&e<max&&l<=c&&a<=c-l&&b<=c-l),
 ([c,l,a,b,e,x,u,v])=>Number(u===1n&&v===1n&&e===x&&l+a+b<=c),
 ([c,l,a,b,e,x,u,v])=>Number(u===1n&&v===1n&&e<max&&l+a+b<=c),
 ([c,l,a,b,e,x,u,v])=>Number(v===1n&&e===x&&e<max&&l+a+b<=c),
 ([c,l,a,b,e,x,u,v])=>Number(u===1n&&e===x&&e<max&&l+a+b<=c),
];
try{
 writeFileSync(join(dir,'admit.c'),c);writeFileSync(join(dir,'Admission.java'),java);
 const parse=s=>s.trim().split(/\r?\n/).map(x=>{assert.match(x,/^[01]$/);return Number(x);});
 for(const cc of ['gcc','clang']){for(const opt of ['-O0','-O2']){
  run(cc,['-std=c11','-Wall','-Wextra','-Werror',opt,'-fsanitize=undefined','-fno-sanitize-recover=all','admit.c','-o','native']);
  assert.deepEqual(parse(run(join(dir,'native'),[],input)),expected);
 }}
 run('clang',['--target=wasm32','-O2','-nostdlib','-DWASM','-Wl,--no-entry','-Wl,--export=admit','admit.c','-o','admit.wasm']);
 const mod=new WebAssembly.Module(readFileSync(join(dir,'admit.wasm')));assert.deepEqual(WebAssembly.Module.imports(mod),[]);
 const fn=new WebAssembly.Instance(mod).exports.admit;
 assert.deepEqual(rows.map(r=>fn(...r.slice(0,6),Number(r[6]),Number(r[7]))),expected);
 run('javac',['Admission.java']);assert.deepEqual(parse(run('java',['-cp',dir,'Admission'],input)),expected);
 const caught=mutants.map(m=>rows.reduce((n,r,i)=>n+Number(m(r)!==expected[i]),0));assert.ok(caught.every(n=>n>0));
 console.log(JSON.stringify({scope:'SYNTHETIC_HOST_ONLY',vectors:rows.length,admitted:expected.filter(Boolean).length,denied:expected.filter(x=>!x).length,implementations:6,comparisons:rows.length*6,mutantDisagreements:caught}));
}finally{rmSync(dir,{recursive:true,force:true});}

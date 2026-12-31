import {qualifiesUnresolvedNameJsonl} from './compiler-diagnostics-v1.mjs';
import {positiveProcessOK,negativeProcessOK} from './portable-diagnostic-outcome-v1.mjs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,lstatSync,rmSync,realpathSync,openSync,fstatSync,readSync,closeSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
const sha256=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const LIMIT=1024*1024;
// Trusted local compiler only. This is not a sandbox, authenticated build
// attestation, or proof of the absence of writes outside the isolated cwd.
function executableHash(path){
  const fd=openSync(path,'r');
  try{
    const before=fstatSync(fd);if(!before.isFile()||before.size>512*LIMIT)throw Error('EXECUTABLE_LIMIT');
    const h=createHash('sha256'),buffer=Buffer.alloc(65536);let total=0;
    for(;;){const n=readSync(fd,buffer,0,buffer.length,null);if(!n)break;total+=n;if(total>512*LIMIT)throw Error('EXECUTABLE_LIMIT');h.update(buffer.subarray(0,n));}
    const after=fstatSync(fd);if(total!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs)throw Error('EXECUTABLE_CHANGED');
    return h.digest('hex');
  }finally{closeSync(fd);}
}
export function runPortablePair({executable,expectedExecutableSha256,positive,negative,timeoutMs=5000}){
  if(typeof executable!=='string'||!isAbsolute(executable)||!/^[0-9a-f]{64}$/.test(expectedExecutableSha256)||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('INVALID_CONFIGURATION');
  if(!Buffer.isBuffer(positive)||!Buffer.isBuffer(negative)||positive.length>LIMIT||negative.length>LIMIT||blob(positive)!=='91461e385533781a5fc596f5c6f75e963ff14a5d'||blob(negative)!=='e65dd35a794dad4d27f853f4231ba9f7e76b0ece')throw Error('FIXTURE_MISMATCH');
  const binary=realpathSync(executable);
  if(executableHash(binary)!==expectedExecutableSha256)throw Error('EXECUTABLE_MISMATCH');
  const root=mkdtempSync(join(tmpdir(),'atto-diagnostic-pair-'));
  function check(file,bytes){
    const cwd=mkdtempSync(join(root,'case-'));
    const path=join(cwd,file);writeFileSync(path,bytes,{flag:'wx'});
    const p=spawnSync(binary,['--diagnostic-format=jsonl','--check',file],{cwd,shell:false,timeout:timeoutMs,maxBuffer:LIMIT,windowsHide:true,stdio:['ignore','pipe','pipe'],killSignal:'SIGKILL'});
    let unchanged=false;
    try{unchanged=readdirSync(cwd).length===1&&lstatSync(path).isFile()&&readFileSync(path).equals(bytes);}catch{}
    const complete=!p.error&&p.signal===null&&Buffer.isBuffer(p.stderr)&&p.stderr.length<=LIMIT&&Buffer.isBuffer(p.stdout)&&p.stdout.length<=LIMIT;
    return {exitCode:p.status,signal:p.signal,processError:p.error?.code??(p.error?'UNKNOWN':null),artifactPublished:!unchanged,diagnosticsComplete:complete,stdoutEmpty:p.stdout?.length===0,stderrBytes:p.stderr??Buffer.alloc(0)};
  }
  try{
    const good=check('valid.atto',positive);
    const goodOK=positiveProcessOK(good);
    const bad=goodOK?check('unresolved.atto',negative):null;
    const badOK=negativeProcessOK(bad)&&qualifiesUnresolvedNameJsonl({...bad,source:negative.toString('utf8'),file:'unresolved.atto',expected:{subject:'nonexistent_symbol',startByte:31,endByte:49}})===true;
    const stable=executableHash(binary)===expectedExecutableSha256;
    return {schema:'atto.portable-diagnostic-process.v1',scope:'LOCAL_CHECK_ONLY_UNATTESTED',executableSha256:expectedExecutableSha256,positiveSha256:sha256(positive),negativeSha256:sha256(negative),positiveAccepted:goodOK,negativeAccepted:badOK,executableStable:stable,qualified:goodOK&&badOK&&stable};
  }finally{rmSync(root,{recursive:true,force:true});}
}

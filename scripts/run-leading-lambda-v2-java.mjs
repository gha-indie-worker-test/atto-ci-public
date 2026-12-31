// Full-width Java guest route, separately validating compile and runtime.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [checkoutArg,head,tree]=process.argv.slice(2);
assert(checkoutArg&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(tree),
  'usage: node scripts/run-leading-lambda-v2-java.mjs <checkout> <head> <tree>');
const checkout=resolve(checkoutArg),root=dirname(dirname(fileURLToPath(import.meta.url)));
const bytes=readFileSync(join(root,'fixtures/leading-lambda-result-heads-v2/manifest.json'));
const manifest=JSON.parse(bytes);
assert.equal(manifest.schema,'leading-lambda-result-heads-v2-extension');
const digest=b=>createHash('sha256').update(b).digest('hex');
const run=(exe,args,timeout=30000)=>{
  const r=spawnSync(exe,args,{cwd:checkout,encoding:'utf8',timeout,maxBuffer:8*1024*1024});
  assert.ifError(r.error);assert.equal(r.signal,null);return r;
};
const success=(exe,args,timeout)=>{
  const r=run(exe,args,timeout);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;
};
const git=(...args)=>success('git',args).trim();
const identity=()=>{
  assert.equal(git('rev-parse','HEAD'),head);assert.equal(git('write-tree'),tree);
  assert.equal(git('status','--porcelain'),'');
};
identity();
const scratch=mkdtempSync(join(tmpdir(),'atto-lambda-v2-java-'));
try{
  // Clean build avoids using classes from an earlier compiler revision.
  const cpFile=join(scratch,'classpath');
  success('mvn',['-B','-DskipTests','clean','compile','dependency:build-classpath','-Dmdep.outputFile='+cpFile,'-DincludeScope=runtime'],600000);
  const cp=join(checkout,'target/classes')+delimiter+readFileSync(cpFile,'utf8').trim();
  const probe=join(root,'scripts/LeadingLambdaV2JavaProbe.java');
  const rows=[];
  for(const pair of manifest.pairs)for(const fixture of pair.fixtures){
    assert.match(fixture.id,/^[a-z][a-z0-9-]*$/);
    const path=join(scratch,fixture.id+'.atto');
    writeFileSync(path,fixture.source);
    const guest=run('java',['--enable-native-access=ALL-UNNAMED','-Dpolyglot.engine.WarnInterpreterOnly=false','--class-path',cp,probe,path],120000);
    assert.equal(guest.status,0,guest.stderr);
    // JDK 25 emits this exact four-line Truffle dependency warning outside
    // the guest Context.err stream. Retain it in CI logs; reject other stderr.
    const warning=/^WARNING: A terminally deprecated method in sun\.misc\.Unsafe has been called\r?\nWARNING: sun\.misc\.Unsafe::objectFieldOffset has been called by com\.oracle\.truffle\.api\.nodes\.NodeClassImpl\$NodeFieldData \(file:[^\r\n]+\/truffle-api-[^/\r\n]+\.jar\)\r?\nWARNING: Please consider reporting this to the maintainers of class com\.oracle\.truffle\.api\.nodes\.NodeClassImpl\$NodeFieldData\r?\nWARNING: sun\.misc\.Unsafe::objectFieldOffset will be removed in a future release\r?\n$/;
    if(guest.stderr!==''&&!warning.test(guest.stderr))assert.fail(guest.stderr);
    if(guest.stderr)console.error('JDK dependency warning for '+fixture.id+': '+guest.stderr.trim());
    const line=guest.stdout.trim();let observed;
    if(line==='REJECT')observed={compile:'reject',guest_artifact:false};
    else if(line==='OVERFLOW')observed={compile:'accept',outcome:'trap',reason:'checked-i64-overflow'};
    else{
      const match=/^RETURN (-?(?:0|[1-9][0-9]*))$/.exec(line);
      assert(match,line);
      const n=BigInt(match[1]);assert(n>=-(1n<<63n)&&n<=(1n<<63n)-1n);
      observed={compile:'accept',outcome:'return',value:match[1]};
    }
    const matches=Object.entries(pair.expected).every(([k,v])=>observed[k]===v);
    rows.push({id:fixture.id,sourceSha256:digest(fixture.source),expected:pair.expected,observed,matches});
  }
  identity();
  console.log(JSON.stringify({schema:'leading-lambda-result-heads-v2-java-receipt',head,tree,probeSha256:digest(readFileSync(probe)),manifestSha256:digest(bytes),route:'JVM guest',rows,matches:rows.filter(r=>r.matches).length}));
  if(rows.some(r=>!r.matches))process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}

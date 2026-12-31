// Usage: node bin/check-file-session.mjs BACKEND COMPILER
// Java takes a classpath. JS takes a checkout. This measures diagnostics,
// never runtime conformance or successful static checking of valid sources.
import {readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const [backend, path] = process.argv.slice(2);
assert.ok(['rs','js','java','net','cranelift','llvm','forge'].includes(backend) && path);
const manifest = JSON.parse(readFileSync(new URL('../contracts/par-filesession-v1.json',import.meta.url)));
const cases = manifest.cases.map(c=>({
  id:c.id, expected:c.expected_static,
  source:readFileSync(new URL('../fixtures/actor-protocol-typestate-v1/'+c.file,import.meta.url),'utf8')
}));
assert.equal(manifest.schema,'attolang.par-filesession-source.v1');
assert.deepEqual(cases.filter(c=>c.expected==='PASS').map(c=>c.id).sort(),
  ['file-session-legacy-equivalent','file-session-static-valid']);
assert.equal(cases.length,8);
const template = cases.find(c=>c.id==='file-session-static-valid').source;
for (const [id,statement] of [
  ['bare','spawn FileServer();'],
  ['unawaited','val lost = spawn FileServer();'],
  ['nested','log(await spawn FileServer());'],
  ['wrapped','val lost = (await spawn FileServer());'],
  ['chained','val lost = await spawn FileServer().other();']
]) {
  for(const [position,anchor] of [['before','val unopened = await spawn FileServer();'],['after','return 0;']]){
    assert.equal(template.split(anchor).length,2);
    cases.push({id:'spawn-'+id+'-'+position,expected:'E_PROTOCOL_CFG_UNSUPPORTED',
      source:template.replace(anchor,statement+' '+anchor)});
  }
}
assert.equal(new Set(cases.map(c=>c.id)).size,18);
const js = backend==='js' ? (await import(pathToFileURL(resolve(path,'src/program-v2.mjs')))).compileProgramV2 : null;
function diagnostic(source){
  if (backend==='js'){
    assert.equal(typeof js,'function');
    try { js(source); } catch(e) { if (!e || typeof e.code !== 'string') throw e; return e.code; }
    throw Error('unexpected JS artifact');
  }
  const dir=mkdtempSync(join(tmpdir(),'atto-session-'));
  try {
    const file=join(dir,'input.atto');
    writeFileSync(file,source);
    const args={
      rs:[file,'-o','out.wasm'],forge:[file,'-o','out.cpp'],
      java:['--enable-native-access=ALL-UNNAMED','-Dpolyglot.engine.WarnInterpreterOnly=false','-cp',path,'dev.oreslang.launcher.OresMain','--check',file],
      net:['compile',file,'--out',join(dir,'OresGenerated.dll')],
      cranelift:['emit-object',file], llvm:[file]
    }[backend];
    const r=spawnSync(backend==='java'?'java':resolve(path),args,{cwd:dir,timeout:20000,encoding:'utf8'});
    if(r.error)throw r.error;
    assert.equal(r.signal,null);
    assert.equal(r.status,backend==='forge'?2:1,r.stderr);
    assert.equal(r.stdout,'');
    assert.deepEqual(readdirSync(dir),['input.atto']);
    return r.stderr;
  } finally { rmSync(dir,{force:true,recursive:true}); }
}
let matched=0, unsupported=0, deniedValid=0;
for(const {source,id,expected} of cases){
  const msg=diagnostic(source);
  const codes=new Set(msg.match(/\bE_[A-Z0-9_]+\b/g) ?? []);
  const actual=codes.size===1 ? [...codes][0] : 'OTHER';
  const status=expected!=='PASS' && actual===expected ? 'MATCH' :
    ['E_PROTOCOL_RUNTIME_UNSUPPORTED','E_UNSUPPORTED_PROTOCOL_LOWERING'].includes(actual) ? 'UNSUPPORTED' : 'MISMATCH';
  if(status==='MATCH')matched++;
  if(status==='UNSUPPORTED')unsupported++;
  if(expected==='PASS' && actual==='E_PROTOCOL_RUNTIME_UNSUPPORTED')deniedValid++;
  console.log(status,backend,id,actual,createHash('sha256').update(source).digest('hex'),actual==='OTHER'?msg.slice(0,110):'');
}
console.log('RESULT',backend,matched,unsupported,cases.length-matched-unsupported);
if(matched!==16 || unsupported!==2 || deniedValid!==2) process.exitCode=1;

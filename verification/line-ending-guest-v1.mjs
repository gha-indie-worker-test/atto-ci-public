import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const bytes=readFileSync(new URL('../contracts/conformance/line-ending-guest-v1.json',import.meta.url));
const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
assert.equal(blob,'8502f060767c510d3552545a8110489fc63c76dc');
const corpus=JSON.parse(bytes);
assert.equal(corpus.schema,'atto-line-ending-guest-v1');
assert.equal(corpus.status,'TEST_PLAN_NOT_EXECUTED');
assert.equal(corpus.cases.length,12);
assert.equal(new Set(corpus.cases.map(c=>c.id)).size,12);
const compiler=resolve('artifacts/compiler/linux-x64/oresnet');
const scratch=mkdtempSync(join(tmpdir(),'atto-net-line-endings-'));
const root='artifacts/line-ending-v1-'+process.pid;
assert.equal(existsSync(root),false,'fresh output root required');
function invoke(exe,args,timeout){
  const r=spawnSync(exe,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});
  assert.ifError(r.error);assert.equal(r.signal,null,exe);
  return r;
}
let positive=0,negative=0;
try{
  for(const c of corpus.cases){
    assert.match(c.id,/^[a-z-]+$/);
    assert.match(c.sourceHex,/^(?:[0-7][0-9a-f])+$/);
    const source=join(scratch,c.id+'.atto');
    writeFileSync(source,Buffer.from(c.sourceHex,'hex'));
    if(c.expected.kind==='return'){
      assert.equal(c.expected.value,42,c.id);
      const out=root+'/'+c.id,app=resolve(out,'linux-x64/oreslang-app');
      assert.equal(existsSync(app),false,c.id);
      const built=invoke('bash',['scripts/publish-linux.sh',source,out],600000);
      assert.equal(built.status,0,c.id+' '+built.stderr);
      assert.ok(existsSync(app),c.id);
      const verified=invoke('bash',['verification/assert-linux-native-release.sh',app],15000);
      assert.equal(verified.status,0,c.id+' '+verified.stderr);
      const guest=invoke(app,[],15000);
      assert.equal(guest.status,0,c.id);
      assert.equal(guest.stdout,'42\n',c.id);
      assert.equal(guest.stderr,'',c.id);
      console.log(c.id+' nativeSha256='+createHash('sha256').update(readFileSync(app)).digest('hex'));
      positive++;
    }else{
      assert.deepEqual(c.expected,{kind:'reject',phase:'compile'});
      assert.ok(existsSync(compiler),'positive compiler qualification required first');
      const dll=join(scratch,c.id+'.dll');
      const denied=invoke(compiler,['compile',source,'--out',dll],15000);
      assert.equal(denied.status,1,c.id);
      assert.match(denied.stderr,/unterminated block comment/i,c.id);
      assert.equal(denied.stdout,'',c.id);
      assert.equal(existsSync(dll),false,c.id);
      negative++;
    }
  }
  assert.equal(positive,9);assert.equal(negative,3);
  console.log(JSON.stringify({positive,negative}));
}finally{rmSync(scratch,{recursive:true,force:true});rmSync(root,{recursive:true,force:true});}

// Exact public JS compiler source, deterministic final ESM and actual child-process guests.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'fixtures/design-pattern-guests-v1/manifest.json'),'utf8'));
const pin={head:'c8894b47c7dfd80548715a153064ec9359284fdb',tree:'933bd9b79030abb9b7896b1164aefdf1a3a51d9e'};
assert.ok(process.env.ATTO_COMPILER_REPO);
const repo=realpathSync(process.env.ATTO_COMPILER_REPO);
const command=(program,args,cwd,timeout=30000)=>spawnSync(program,args,{cwd,encoding:'utf8',timeout,maxBuffer:4<<20});
function observe(p,label){assert.equal(p.error,undefined,label+': process error');assert.equal(p.signal,null,label+': signal');assert.ok(Number.isInteger(p.status));}
function checked(p,label){observe(p,label);assert.equal(p.status,0,label+': '+p.stderr);return p.stdout;}
const git=(dir,...args)=>checked(command('git',['-C',dir,...args],dir,10000),'git').trim();
function verify(){assert.equal(git(repo,'rev-parse','HEAD'),pin.head);assert.equal(git(repo,'rev-parse','HEAD^{tree}'),pin.tree);assert.equal(git(repo,'status','--porcelain','--untracked-files=all'),'');assert.equal(git(root,'status','--porcelain','--untracked-files=all'),'');}
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const compiler=join(repo,'src/program-v2.mjs'),worker=join(root,'tests/design-pattern-js-worker.mjs');
verify();
assert.equal(manifest.cases.length,51);assert.equal(new Set(manifest.cases.map(c=>c.id)).size,51);
const scratch=mkdtempSync(join(tmpdir(),'atto-js-patterns-'));
const rows=[];
try{
 const compile=(source,out,grant)=>command(process.execPath,['--max-old-space-size=256',worker,'compile',compiler,source,out,grant?'stdout':'pure'],scratch);
 function execute(id,source,expected){
   const out=join(scratch,id+'.mjs'),repeat=join(scratch,id+'.repeat.mjs'),result=join(scratch,id+'.json');
   const grant=expected.stdout!=='';
   const p=compile(source,out,grant);observe(p,id+' compile');
   if(p.status===2){assert.equal(existsSync(out),false);assert.ok(p.stderr.trim());return {status:'COMPILER_REJECTED',diagnostic:p.stderr.trim()};}
   checked(p,id+' compile');assert.equal(p.stdout,'');assert.equal(p.stderr,'');
   assert.ok(lstatSync(out).isFile());const bytes=readFileSync(out);
   checked(compile(source,repeat,grant),id+' repeat compile');assert.deepEqual(readFileSync(repeat),bytes);
   try{
     const g=command(process.execPath,['--max-old-space-size=128',worker,'execute',out,result,grant?'stdout':'pure'],scratch,10000);
     checked(g,id+' guest');assert.equal(g.stdout,'','unexpected ambient stdout');assert.equal(g.stderr,'');
     assert.ok(lstatSync(result).isFile());
     const actual=JSON.parse(readFileSync(result,'utf8'));
     return {status:JSON.stringify(actual)===JSON.stringify(expected)?'GUEST_MATCH':'GUEST_MISMATCH',actual,expected,esm_sha256:hash(bytes)};
   }catch(e){return {status:'GUEST_FAILED',diagnostic:String(e.message),esm_sha256:hash(bytes)};}
 }
 const bad=join(scratch,'negative.atto'),badOut=join(scratch,'negative.mjs');
 writeFileSync(bad,'pub fnc main(): int { return missing_pattern_symbol; }');
 const neg=compile(bad,badOut,false);observe(neg,'negative');assert.equal(neg.status,2);assert.match(neg.stderr,/symbol|unknown|undefined|undeclared|unbound|identifier/i);assert.equal(existsSync(badOut),false);
 const good=join(scratch,'positive.atto');writeFileSync(good,'pub fnc main(): int { return 42; }');
 assert.equal(execute('positive-control',good,{value:'42',stdout:''}).status,'GUEST_MATCH');
 const hosted=join(scratch,'stdout.atto'),denied=join(scratch,'denied.mjs');
 writeFileSync(hosted,'pub fnc main(): int { stdio.out.write("R"); return 42; }');
 const deny=compile(hosted,denied,false);observe(deny,'stdout deny');assert.equal(deny.status,2);assert.match(deny.stderr,/E_STDOUT_PROFILE/);assert.equal(existsSync(denied),false);
 assert.equal(execute('stdout-control',hosted,{value:'42',stdout:'R'}).status,'GUEST_MATCH');
 for(const c of manifest.cases){
   assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');
   const source=join(root,'fixtures/design-pattern-guests-v1',c.path);assert.ok(lstatSync(source).isFile()&&realpathSync(source)===resolve(source));
   const bytes=readFileSync(source);assert.equal(blob(bytes),c.blob);
   const local=join(scratch,c.path);writeFileSync(local,bytes,{flag:'wx'});
   rows.push({id:c.id,source_blob:c.blob,...execute(c.id,local,{value:c.expected.value,stdout:c.expected.stdout})});
 }
 verify();assert.equal(rows.length,51);const matched=rows.filter(x=>x.status==='GUEST_MATCH').length;
 console.log(JSON.stringify({schema:'atto.patterns.js-esm-receipt.v1',backend:'js',route:'program-v2',compiler_head:pin.head,compiler_tree:pin.tree,compiler_entry_sha256:hash(readFileSync(compiler)),worker_sha256:hash(readFileSync(worker)),fixture_head:git(root,'rev-parse','HEAD'),fixture_tree:git(root,'rev-parse','HEAD^{tree}'),negative_control:'REJECTED_NO_ESM',stdout_control:'DENIED_THEN_EXECUTED',native_aot:'NOT_PROVEN',matched,rows},null,2));
 if(matched!==51)process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}

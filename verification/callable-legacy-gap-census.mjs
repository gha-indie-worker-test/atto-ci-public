import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

// Candidate census, NOT a language-spec ratification or a whole-backend pass.
// Historical #187 grouped-nullary forms are not assumed implemented.
const compiler = resolve(process.argv[2] ?? 'compiler/Ores.Net.Compiler/bin/Release/net10.0/linux-x64/oresnet.dll');
const host = resolve('host/Ores.Net.NativeHost/Ores.Net.NativeHost.csproj');
const root = mkdtempSync(join(tmpdir(), 'atto-callable-census-'));
const cases = [];
const add = (id, source, expected, kind) => cases.push({id,source,expected,kind});
const wrap = expression => 'pub fnc main(): int { return ' + expression + '; }';
for (const [id,body,value] of [['subtract','20 - 3',17],['precedence','3 + 2 * 13',29],['group','(3 + 2) * 13',65]]) {
  for (const [label,clause] of [['plain',''],['colon',': int'],['arrow','=> int'],['grouped-colon','(: int)'],['grouped-arrow','(=> int)']])
    add(id+'-'+label,wrap('(|| '+clause+' -> '+body+')()'),value,'candidate');
}
for (const [id,expression,value] of [
  ['postfix-expr','(|| -> 20 - 3 as <int>)()',17],
  ['postfix-block','(|| -> { return 3 + 2 * 13; } as <int>)()',29],
  ['postfix-group','(|| -> (3 + 2) * 13 as <int>)()',65],
  ['grouped-block','(|| (=> int) -> { return 42; })()',42]
]) add(id,wrap(expression),value,'candidate');
add('inline-begin','int <- main() begin return 42; end',42,'candidate');
add('nextline-inline-begin','int <- main()\nbegin return 42;\nend',42,'candidate');
add('baseline','pub fnc main(): int { return 42; }',42,'required');
add('standalone-begin','int <- main()\nbegin\nreturn 42;\nend',42,'required');
for (const [id,expr] of [
 ['duplicate-result','(|| (: int) -> 42 as <int>)()'],
 ['duplicate-postfix','(|| -> 42 as <int> as <int>)()'],
 ['malformed-angle','(|| -> 42 as <int)()'],
 ['empty-clause','(|| (: ) -> 42)()'],
 ['missing-delimiter','(|| (=> int -> 42)()'],
 ['wrong-arity','(|| (: int) -> 42)(1)']
]) add(id,wrap(expr),null,'negative');
function run(args) {
  const r=spawnSync('dotnet',args,{encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024});
  if(r.error || r.signal || !Number.isInteger(r.status)) throw new Error('execution infrastructure failed: '+JSON.stringify({args,error:String(r.error),signal:r.signal}));
  return r;
}
let supported=0, unsupported=0, negative=0, required=0, failed=0;
try {
 for (const c of cases) {
  const d=join(root,c.id);mkdirSync(d);
  const source=join(d,'main.atto'), dll=join(d,'OresGenerated.dll');
  writeFileSync(source,c.source+'\n','utf8');
  const check=run([compiler,'check',source]);
  const compile=run([compiler,'compile',source,'--out',dll]);
  const noArtifact=!existsSync(dll);
  if(check.status===1 && compile.status===1 && noArtifact && check.stderr.trim() && compile.stderr.trim()) {
    if(c.kind==='negative'){negative++;console.log('CALLABLE_NEGATIVE_PASS '+c.id);}
    else if(c.kind==='candidate'){unsupported++;console.log('CALLABLE_CANDIDATE_UNSUPPORTED '+c.id+' '+JSON.stringify(compile.stderr.trim()));}
    else {failed++;console.error('CALLABLE_REQUIRED_DENIED '+c.id+' '+compile.stderr);}
    continue;
  }
  if(check.status!==0 || compile.status!==0 || noArtifact || c.kind==='negative') {
    failed++;console.error('CALLABLE_ADMISSION_MISMATCH '+c.id+' '+JSON.stringify({check:check.status,compile:compile.status,noArtifact,diagnostic:compile.stderr}));continue;
  }
  const build=run(['build',host,'-c','Release','-t:Rebuild','-p:PublishAot=false','-p:SelfContained=false','-p:PublishTrimmed=false','-p:GeneratedAssembly='+dll,'-o',join(d,'host')]);
  if(build.status!==0){failed++;console.error('CALLABLE_BUILD_FAIL '+c.id+' '+build.stdout+' '+build.stderr);continue;}
  const guest=run([join(d,'host','oreslang-app.dll')]);
  if(guest.status!==0 || guest.stdout!==String(c.expected)+'\n' || guest.stderr!=='') {failed++;console.error('CALLABLE_GUEST_MISMATCH '+c.id+' '+JSON.stringify(guest));continue;}
  if(c.kind==='required')required++;else supported++;
  console.log('CALLABLE_GUEST_PASS '+c.id+' expected='+c.expected);
 }
 console.log('CALLABLE_GAP_CENSUS required='+required+' supported_candidates='+supported+' unsupported_candidates='+unsupported+' negative='+negative+' failed='+failed+' total='+cases.length);
 if(required!==2 || supported+unsupported!==21 || negative!==6 || failed!==0 || cases.length!==29) process.exitCode=1;
} finally {rmSync(root,{recursive:true,force:true});}

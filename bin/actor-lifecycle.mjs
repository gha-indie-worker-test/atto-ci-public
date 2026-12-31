// Syntax evidence only. Use a built Java class directory or a compiler source directory.
// node bin/actor-lifecycle.mjs rs ../atto-source.rs/src
// node bin/actor-lifecycle.mjs llvm ../atto-source.llvm/frontend/src
// node bin/actor-lifecycle.mjs js ../atto-source.js/src
// node bin/actor-lifecycle.mjs java ../atto-source.java/target/classes
// node bin/actor-lifecycle.mjs vectors
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export function vectors() {
  const rows = [];
  const seen = new Set();
  function add(source, expected = null) {
    if (seen.has(source)) throw Error('duplicate lifecycle case: ' + source);
    seen.add(source);
    rows.push({source, expected});
  }
  for (const op of ['checkpoint','fork','migrate','hibernate','restore','suspend','resume','terminate']) {
    const binding = op === 'checkpoint' ? 'snapshot' : op === 'fork' ? 'replica' : null;
    const prefix = binding ? 'const ' + binding + ' = ' : '';
    const operand = ['fork','restore'].includes(op) ? 'snapshot' : 'actor';
    const destination = op === 'migrate' ? 'destination' : null;
    const suffix = destination ? ', destination;' : ';';
    const head = prefix + op;
    const tail = operand + suffix;
    const ok = [binding,op,operand,destination];
    for (const gap of [' ','  ','\t','\r','\n','\r\n','\v','\f',' /* trivia */ '])
      add(head + '!' + gap + tail,ok);
    add('/* resume!(x) */ '+head+'! worker_2'+suffix+' // end',
        [binding,op,'worker_2',destination]);
    for (const token of ['!', '!! ', ' ! ', '/*x*/! ', '!/*x*/ ', '!\u00a0', '!\u2003', '!eq ', '!= '])
      add(head + token + tail);
    for (const fragment of ['!('+operand+')'+suffix,'! ('+operand+')'+suffix,
        '! '+tail.slice(0,-1),'! '+tail+' resume! x;', '! '+tail+';', '! ;',
        '! return'+suffix,'! "worker"'+suffix,'! worker()'+suffix,'! a.b'+suffix,
        '! '+operand+', extra, third;', '! '+operand+' + x'+suffix])
      add(head+fragment);
    add((binding ? '' : 'const result = ')+op+'! '+tail);
  }
  for (const s of ['migrate! a;', 'migrate! a b;', 'migrate! a, ;',
      'migrate! a, actor;', 'restore! actor;', 'const x = fork! actor;',
      'const actor = checkpoint! a;', 'const x = checkpoint! a, b;',
      'const x = fork! s, t;', 'resume! actor, b;', 'resume! actor; 0',
      'resume! actor; /*', 'resume! actor; "x"', '/* resume! actor; */',
      'migratE! a, b;', 'resume! a;\u202e', '']) add(s);
  return rows;
}

function run(cmd,args) {
  const r=spawnSync(cmd,args,{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
  if (r.error || r.status!==0) throw r.error ?? Error(cmd+' failed: '+r.stderr);
  return r.stdout;
}

function driver(target,root,tmp,sources) {
  if (target==='java') {
    const file=join(tmp,'Probe.java');
    writeFileSync(file,`import dev.oreslang.parser.ActorLifecyclePreview;
class Probe {
  public static void main(String[] args) {
    for(String source:args) {
      try {
        var v=ActorLifecyclePreview.parse(source);
        System.out.println((v.binding()==null?"":v.binding())+"\\t"+v.operation()+"\\t"+v.operand()+"\\t"+(v.destination()==null?"":v.destination()));
      } catch(IllegalArgumentException e) { System.out.println("-"); }
    }
  }
}`);
    return run('java',['-cp',root,file,...sources]);
  }
  if (!['rs','llvm'].includes(target)) throw Error('expected rs, llvm, java or js');
  const modules=['ast','diag','lexer','parser',...(target==='rs'?
    ['channel_width','collection_layout','collection_layout_type','collection_layout_plan']:
    ['constructor_delegation_rank','array_slot_guest'])];
  const file=join(tmp,'probe.rs'),bin=join(tmp,'probe');
  writeFileSync(file,modules.map(m=>'#[path='+JSON.stringify(join(root,m+'.rs'))+'] mod '+m+';').join('\n')+`
fn main() {
    for source in std::env::args().skip(1) {
        match lexer::lex(&source).and_then(|ts| parser::Parser::new(ts).parse_lifecycle_preview()) {
            Ok(v) => println!("{}\\t{}\\t{}\\t{}",v.binding.unwrap_or_default(),v.operation,v.operand,v.destination.unwrap_or_default()),
            Err(_) => println!("-"),
        }
    }
}`);
  run('rustc',['--edition=2021','-Adead_code',file,'-o',bin]);
  return run(bin,sources);
}

export async function check(target,dir) {
  const cases=vectors(), sources=cases.map(x=>x.source),root=resolve(dir);
  let actual;
  if (target==='js') {
    const {inspectActorLifecycle,CompileError}=await import(pathToFileURL(join(root,'compiler.mjs')));
    actual=sources.map(s=>{
      try {
        const v=inspectActorLifecycle(s);
        return [v.binding,v.operation,v.operand,v.destination];
      } catch(e) { if (!(e instanceof CompileError)) throw e; return null; }
    });
  } else {
    const tmp=mkdtempSync(join(tmpdir(),'atto-lifecycle-'));
    try {
      const out=driver(target,root,tmp,sources);
      actual=out.replace(/\r?\n$/, '').split(/\r?\n/).map(line=>line==='-'?null:line.split('\t').map(x=>x||null));
    } finally {rmSync(tmp,{recursive:true,force:true});}
  }
  if (actual.length!==cases.length) throw Error('incomplete or extra adapter output');
  const failures=cases.flatMap(({source,expected},i)=>
    JSON.stringify(actual[i])===JSON.stringify(expected)?[]:[{source,expected,actual:actual[i]}]);
  return {target,scope:'lifecycle syntax preview',guest:'NOT_EXECUTED',cases:cases.length,
    positive:cases.filter(c=>c.expected).length,failures};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [, , target,dir]=process.argv;
  if (target==='vectors') console.log(JSON.stringify(vectors(),null,2));
  else {
    const result=await check(target,dir);
    console.log(JSON.stringify(result));
    if (result.failures.length) process.exitCode=1;
  }
}

import {pipeline} from './pipeline.mjs';
import {bounds} from './bounds.mjs';
import {cases} from './cases.mjs';
import {fileURLToPath} from 'node:url';
const generator=fileURLToPath(new URL('../callable-virtual-v1/',import.meta.url));
const suite=process.argv[4]??'scalar';
if(process.argv.length>5||!['scalar','virtual','forwarding','bounds','pipeline'].includes(suite))throw Error('expected scalar, virtual, forwarding, bounds or pipeline');
const exact=suite==='forwarding'||suite==='bounds';
if(suite==='pipeline'){
  if(pipeline.length!==12||new Set(pipeline.map(c=>c.id)).size!==12)throw Error('incomplete pipeline corpus');
  cases.splice(0,cases.length,...pipeline);
}else if(suite==='bounds'){
  if(bounds.length!==212||new Set(bounds.map(c=>c.id)).size!==212)throw Error('incomplete bounds corpus');
  cases.splice(0,cases.length,...bounds);
}else if(suite==='forwarding'){
  const cwd=fileURLToPath(new URL('../callback-forwarding-v1/',import.meta.url));
  const programs=JSON.parse(execFileSync('python3',['-c',`
import check, hashlib, json
rows=[]
for info,source in check.cases((check.ROOT/'pairs.json').read_bytes()):
    if hashlib.sha256(source.encode()).hexdigest()!=info['sha256']:
        raise ValueError(info['file'])
    rows.append(dict(id=info['file'],source=source,value=info['expected']))
print(json.dumps(rows))
`],{cwd,encoding:'utf8'}));
  if(programs.length!==30||new Set(programs.map(c=>c.id)).size!==30||
     programs.filter(c=>typeof c.value==='string'&&/^E_CALLBACK_[A-Z]+$/.test(c.value)).length!==15)
    throw Error('incomplete forwarding corpus');
  cases.splice(0,cases.length,...programs);
}else if(suite==='virtual'){
  const programs=JSON.parse(execFileSync('python3',['-c',`
import check, json, hashlib
generated={c['id']:s for gen in (check.programs,check.callbacks) for c,s in gen()}
rows=[]
for case in check.validate(check.ROOT):
    name=case['id']
    source=generated[name] if name in generated else (check.ROOT/(name+'.atto')).read_bytes()
    check.require(hashlib.sha256(source).hexdigest()==case['sha256'],name)
    rows.append(dict(id=name,source=source.decode(),value=case.get('exit')))
print(json.dumps(rows))
`],{cwd:generator,encoding:'utf8'}));
  if(programs.length!==356||programs.filter(c=>c.value===null).length!==40)throw Error('incomplete virtual corpus');
  cases.splice(0,cases.length,...programs);
}else{
const matrix=JSON.parse(execFileSync('python3',['-c',
  'from slot_matrix import programs;import json;print(json.dumps([dict(id=c["id"],source=s.decode(),value=c["exit"]) for c,s in programs()]))'
],{cwd:generator,encoding:'utf8'}));
if(matrix.length!==228||cases.length!==36)throw Error('incomplete corpus');
cases.push(...matrix);
}
import {readFileSync,lstatSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [target,path]=process.argv.slice(2);
if(!path||!['js','rust','rust-opt','rs'].includes(target))throw Error('expected js PROGRAM-V2.MJS or rust[-opt] ATTOC-RUST or rs ATTOC');
const compiler=target==='js'?await import(pathToFileURL(resolve(path))):null;
async function execute(source){
  if(compiler){
    let code;
    try{code=compiler.compileProgramV2(source);}
    catch(e){
      if(!(e instanceof compiler.ProgramCompileError))throw e;
      if(!exact)return null;
      if(!/^E_CALLBACK_[A-Z]+$/.test(e.code))throw e;
      return e.code;
    }
    const module=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
    return module.main();
  }
  const dir=mkdtempSync(join(tmpdir(),'atto-call-'));
  try{
    const input=join(dir,'input.atto'),output=join(dir,'guest');
    writeFileSync(input,source);
    if(target==='rs'){
      const c=spawnSync(resolve(path),[input,'-o',output],{timeout:60000,encoding:'utf8'});
      if(c.error||c.signal)throw c.error??Error(c.signal);
      if(c.status===1&&!c.stdout&&!lstatSync(output,{throwIfNoEntry:false})){
        const diagnostic=c.stderr.match(/^.*input\.atto:\s*\d+:\d+: (E_[A-Z0-9_]+): [^\n]+\n$/);
        if(!diagnostic)throw Error('unexpected compiler error '+c.stderr);
        return exact?diagnostic[1]:null;
      }
      if(c.status!==0||c.stderr||c.stdout)throw Error('Wasm compilation failed '+c.stderr);
      const module=new WebAssembly.Module(readFileSync(output));
      if(WebAssembly.Module.imports(module).length)throw Error('unexpected guest imports');
      const guest=new WebAssembly.Instance(module).exports;
      const value=guest.main();
      if(typeof value!=='bigint'||guest.panic_code?.value!==0)throw Error('invalid Wasm result');
      return value;
    }
    const flags=target==='rust-opt'?['--optimize']:[];
    const c=spawnSync(resolve(path),['compile',...flags,input,'-o',output],{timeout:60000,encoding:'utf8'});
    if(c.error||c.signal)throw c.error??Error(c.signal);
    if(c.status===2&&!c.stdout&&exact){
      if(lstatSync(output,{throwIfNoEntry:false}))throw Error('rejected program emitted an artifact');
      if(!/^E_CALLBACK_[A-Z]+\n$/.test(c.stderr))throw Error('unexpected diagnostic '+c.stderr);
      return c.stderr.trimEnd();
    }
    if(c.status===2&&!c.stdout&&/^E_(SYNTAX|UNKNOWN_NAME|DUPLICATE_BINDING|UNSUPPORTED)\n$/.test(c.stderr))return null;
    if(c.status!==0||c.stderr||c.stdout)throw Error('compiler failure '+c.stderr);
    const guest=spawnSync(output,[],{timeout:30000});
    if(guest.error||guest.status!==0||guest.stderr.length||guest.stdout.length!==8)throw Error('invalid guest execution');
    return guest.stdout.readBigInt64LE();
  }finally{rmSync(dir,{recursive:true,force:true});}
}
let passed=0;
for(const {id,source,value} of cases){
  try{
    const got=await execute(source);
    const expected=typeof value==='number'?BigInt(value):value;
    if(got!==expected)throw Error('expected '+expected+', received '+got);
    passed++;
  }catch(e){console.error(id,e.message);process.exitCode=1;}
}
console.log(target,suite,passed,'/',cases.length);

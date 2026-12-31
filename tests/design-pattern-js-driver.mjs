// Child process for production ESM emission and bounded scalar guest calls.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const [mode,...args]=process.argv.slice(2);
if(mode==='compile'){
  const [repo,input,output]=args;
  const {compileProgramV2}=await import(pathToFileURL(join(repo,'src/program-v2.mjs')).href);
  const source=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(input));
  let code;
  try{code=compileProgramV2(source,{stdout:true});}
  catch(e){if(!/^error: program v2:/.test(String(e.message)))throw e;process.stderr.write(String(e.message)+'\n');process.exitCode=2;}
  if(process.exitCode!==2){assert.equal(typeof code,'string');assert.ok(code.length>0);writeFileSync(output,code,{flag:'wx'});}
}else if(mode==='execute'){
  const guest=await import(pathToFileURL(args[0]).href);
  assert.equal(typeof guest.main,'function');
  let stdout='';
  const sink=s=>{assert.equal(typeof s,'string');assert.ok(stdout.length+s.length<=65536);stdout+=s;};
  // Program-v2 emits an explicit stdout capability only for hosted programs.
  // Supplying it to a zero-argument pure entry would change its arity.
  const code=readFileSync(args[0],'utf8');
  const hosted=code.includes('function _writeStdout(sink,message)');
  const result=hosted?guest.main(sink):guest.main();
  assert.equal(typeof result,'bigint');
  process.stdout.write(JSON.stringify({value:String(result),stdout})+'\n');
}else throw Error('unsupported driver mode');

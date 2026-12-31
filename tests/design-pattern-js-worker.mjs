// Runs only compiler-emitted ESM, with explicit bounded stdout capability.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const [action,first,second,third,fourth]=process.argv.slice(2);
if(action==='compile'){
  const {compileProgramV2,compileToProgramIRV2,compileProgramIRV2}=await import(pathToFileURL(first));
  const source=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(second));
  const options={stdout:fourth==='stdout'};
  let emitted,ir;
  try{ir=compileToProgramIRV2(source,options);emitted=compileProgramV2(source,options);}
  catch(e){process.stderr.write(String(e.message)+'\n');process.exit(2);}
  assert.equal(compileProgramIRV2(JSON.parse(JSON.stringify(ir)),options),emitted,'checked IR and source emission differ');
  assert.ok(Buffer.byteLength(emitted)>0&&Buffer.byteLength(emitted)<=4*1024*1024);
  writeFileSync(third,emitted,{flag:'wx'});
}else if(action==='execute'){
  const guest=await import(pathToFileURL(first));
  assert.equal(typeof guest.main,'function');
  let stdout='';
  const sink=s=>{assert.equal(typeof s,'string');assert.ok(Buffer.byteLength(stdout)+Buffer.byteLength(s)<=65536);stdout+=s;};
  const value=third==='stdout'?guest.main(sink):guest.main();
  assert.equal(typeof value,'bigint','signed-i64 guest result required');
  assert.ok(value>=-(1n<<63n)&&value<1n<<63n);
  writeFileSync(second,JSON.stringify({value:String(value),stdout}),{flag:'wx'});
}else throw Error('unknown worker action');

// Compile and exercise a restricted Counter using two compiler-emitted C# components.
// A request consists of a canonical two-int checkpoint followed by a signed LE i64.
// Zero reads and positive deltas increment count. The limit field is preserved.
import {constants, copyFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

assert.ok(process.env.ATTO_NET_COMPILER);
const compiler=resolve(process.env.ATTO_NET_COMPILER);
const inspect=fileURLToPath(new URL('./assert-linux-native-release.sh',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'atto-net-counter-worker-'));
const worker=join(dir,'native','net-turn');
function run(cmd,args) {
  const r=spawnSync(cmd,args,{cwd:dir,encoding:'utf8',timeout:300000,maxBuffer:8<<20});
  if(r.error) throw r.error;
  assert.equal(r.signal,null);
  assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
}
try {
  writeFileSync(join(dir,'transition.atto'),`define durable actor Counter as
    state { let int count = 0; }
    receive(ActorMail<int> mail) -> void { self.handle_state(critical-write |s| -> { s.count = s.count + mail.value; }); }
end`);
  writeFileSync(join(dir,'schema.atto'),`define durable actor Counter as state { let int count = 0; let int limit = 1000; } end`);
  run(compiler,['emit-durable-counter-v1',join(dir,'transition.atto'),'--out',join(dir,'Transition.g.cs')]);
  run(compiler,['emit-durable-scalar-codec-v1',join(dir,'schema.atto'),'--out',join(dir,'Codec.g.cs')]);
  writeFileSync(join(dir,'NetTurn.cs'),`using System;
using System.Buffers.Binary;
using System.IO;

// The generated codec owns the two-field layout. The generated transition
// applies only to count. No access to the broker, receipts or storage.
internal static class NetTurn
{
    static int Main()
    {
        try
        {
            using var input = Console.OpenStandardInput();
            byte[] frame = new byte[53];
            input.ReadExactly(frame);
            if (input.ReadByte() != -1) return 1;
            var fields = AttoDurableScalarV1.Decode(frame[..45]);
            if (fields.Length != 2) return 2;
            long delta = BinaryPrimitives.ReadInt64LittleEndian(frame.AsSpan(45,8));
            if (delta < 0) return 3;
            fields[0] = AttoDurableCounterV1.Transition(fields[0], delta == 0 ? 2 : 1, delta);
            if (fields[0] < 0) return 4;
            var snapshot = AttoDurableScalarV1.Encode(fields);
            if (snapshot.Length != 45) return 5;
            using var output = Console.OpenStandardOutput();
            output.Write(snapshot);
            output.Flush();
            return 0;
        }
        catch (FormatException) { return 6; }
        catch (IOException) { return 7; }
    }
}
`);
  writeFileSync(join(dir,'Worker.csproj'),`<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <OutputType>Exe</OutputType>
    <AssemblyName>net-turn</AssemblyName>
    <PublishAot>true</PublishAot>
    <SelfContained>true</SelfContained>
    <InvariantGlobalization>true</InvariantGlobalization>
  </PropertyGroup>
</Project>`);
  run('dotnet',['publish','Worker.csproj','-c','Release','-r','linux-x64','-o','native','-warnaserror']);
  run('bash',[inspect,worker]);
  verify();
  if(process.env.ATTO_NET_WORKER_OUT)
    copyFileSync(worker,resolve(process.env.ATTO_NET_WORKER_OUT),constants.COPYFILE_EXCL);
} finally {
  rmSync(dir,{recursive:true,force:true});
}

function verify(){
  function frame(count,limit,delta) {
    const b=Buffer.alloc(53);
    b.write('ATTOST01'); b[8]=1;
    b.writeBigUInt64LE(0x46fd449a4e6cedf0n,9);
    b.writeUInt16LE(2,17);
    b[19]=1;b.writeBigInt64LE(count,20);
    b[28]=1;b.writeBigInt64LE(limit,29);
    let hash=0xcbf29ce484222325n;
    for(const byte of b.subarray(0,37))hash=BigInt.asUintN(64,(hash^BigInt(byte))*0x100000001b3n);
    b.writeBigUInt64LE(hash,37);
    b.writeBigInt64LE(delta,45);
    return b;
  }
  function check(input,expected) {
    const result=spawnSync(worker,[],{input,timeout:10000,maxBuffer:4096});
    if(result.error)throw result.error;
    assert.equal(result.signal,null);
    if(expected) {
      assert.equal(result.status,0,result.stderr.toString());
      assert.deepEqual(result.stdout,expected);
    } else {
      assert.notEqual(result.status,0);
      assert.equal(result.stdout.length,0);
    }
  }
  for(const [count,limit,delta] of [[200n,1000n,0n],[200n,1000n,1n],[0n,-7n,3n],[999999999n,55n,1n]])
    check(frame(count,limit,delta),frame(count+delta,limit,0n).subarray(0,45));
  for(const [count,delta] of [[1000000000n,1n],[-1n,1n],[1n,-1n],[0n,1n<<62n]])
    check(frame(count,1000n,delta));
  const valid=frame(200n,1000n,1n);
  check(valid.subarray(0,52));
  check(Buffer.concat([valid,Buffer.of(0)]));
  for(let i=0;i<45;i++){
    const bad=Buffer.from(valid);bad[i]^=1;check(bad);
  }
  console.log('PASS worker framing, 4 valid and 51 negative cases');
}

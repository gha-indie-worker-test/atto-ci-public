// int, i64 and int64 name one type in atto-cil and need no import: each
// spelling must give the same program. Other sized names stay refused.
// usage: node tests/direct-cil-int-spellings.mjs Atto.Cil.Compiler.dll
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const compiler = resolve(process.argv[2]), dir = mkdtempSync(join(tmpdir(), 'cil-int-'));
const run = args => new Promise(done => {
  const child = spawn('dotnet', args, { timeout: 60000 }); let out = '', err = '';
  child.stdout.on('data', d => out += d); child.stderr.on('data', d => err += d);
  child.on('close', status => done({ status, out, err }));
});
const programs = {
  'int parameters and result': 'pub fnc add(int a, b: int): int { return a + b; } pub fnc main(): int { return add(40, 2); }',
  'typed local': 'pub fnc main(): int { const int n = 40; return n + 2; }',
};
const sized = ['i8', 'i16', 'i32', 'u8', 'u16', 'u32', 'u64', 'int8', 'int16', 'int32', 'uint8', 'uint16', 'uint32', 'uint64'];
const cases = [];
for (const [id, source] of Object.entries(programs)) {
  for (const name of ['int', 'i64', 'int64']) cases.push({ id: `${id}: ${name}`, source: source.replace(/\bint\b/g, name), ok: true });
  for (const name of sized) cases.push({ id: `${id}: ${name}`, source: source.replace(/\bint\b/, name), ok: false });
}
cases.push({ id: 'ordinary name', source: 'pub fnc main(): int { const int i640 = 42; return i640; }', ok: true });
for (const name of ['i64', 'int64', ...sized])
  cases.push({ id: `name ${name}`, source: `pub fnc main(): int { const int ${name} = 42; return 42; }`, ok: false });
try {
  let next = 0, refused = 0; const guests = [];
  const work = async () => {
    while (next < cases.length) {
      const at = next++, c = cases[at], file = join(dir, `g${at}.atto`), dll = `${file}.dll`;
      writeFileSync(file, c.source);
      const built = await run([compiler, file, dll]);
      if (!c.ok) {
        assert.equal(built.status, 2, `${c.id} was not refused: ${built.out}${built.err}`);
        assert.match(built.err, /^E_[A-Z_]+: /, c.id);
        assert.ok(!existsSync(dll), c.id); refused++; continue;
      }
      assert.equal(built.status, 0, `${c.id}: ${built.err}`);
      guests.push({ id: c.id, dll });
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, cpus().length) }, work));
  // One small host runs every emitted guest.
  const host = join(dir, 'host'); mkdirSync(host);
  writeFileSync(join(host, 'Host.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>');
  writeFileSync(join(host, 'Program.cs'), `foreach (var dll in args)
    System.Console.WriteLine(System.Reflection.Assembly.Load(System.IO.File.ReadAllBytes(dll))
        .GetType("AttoGenerated.Functions", true).GetMethod("main").Invoke(null, null));`);
  const built = await run(['build', join(host, 'Host.csproj'), '-c', 'Release', '-o', join(host, 'out')]);
  assert.equal(built.status, 0, built.out + built.err);
  const ran = await run([join(host, 'out', 'Host.dll'), ...guests.map(g => g.dll)]);
  assert.equal(ran.status, 0, ran.err);
  assert.deepEqual(ran.out.trim().split(/\r?\n/), guests.map(() => '42'), JSON.stringify(guests));
  const accepted = guests.length;
  console.log(`CIL_INT_SPELLINGS_PASS accepted=${accepted} refused=${refused}`);
} finally { rmSync(dir, { recursive: true, force: true }); }

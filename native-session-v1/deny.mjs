// Restricted source paths only. No native manager, library or grant is supplied.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';

const roots = process.argv.slice(2).map(x => resolve(x));
assert.equal(roots.length, 3, 'Expected HDL REALTIME MINI');
const tmp = mkdtempSync(join(tmpdir(), 'atto-deny-'));
const src = join(tmp, 'input.atto');
const scalar = 'pub fnc main(): int { return 42; }';
const bounded = 'type Bounded = int where self >= 1 and self <= 42; pub fnc main() -> int { return 42; }';
const nativeImport = 'import store from "native:archive_store"; ';
const guest = nativeImport + 'pub fnc main(Bytes payload): int { const db = store.open_blocking(); defer db.close(); return db.append_blocking(payload); }';
const denied = [];
function test(name, cmd, args, valid, diagnostic, output) {
  const out = join(tmp, name);
  function invoke(source) {
    writeFileSync(src, source);
    const r = spawnSync(cmd, output ? [...args, src, out] : args,
      {cwd:tmp, input:output ? undefined : source, timeout:180000, maxBuffer:4000000});
    if (r.error) throw r.error;
    assert.equal(r.signal, null);
    return r;
  }
  const ok = invoke(valid);
  assert.equal(ok.status, 0, name+' control failed '+ok.stderr);
  if (output) {
    assert.match(readFileSync(out, 'utf8'), output);
    rmSync(out);
  } else assert.equal(ok.stdout.subarray(0,4).toString('hex'), '7f454c46');
  for (const source of [nativeImport+valid, guest, valid+'\n'+nativeImport]) {
    const r = invoke(source);
    assert.equal(r.status, 1, name+' '+r.stderr);
    assert.match(r.stderr.toString(), diagnostic);
    assert.equal(r.stdout.length, 0);
    assert(!existsSync(out));
  }
  denied.push(name);
}
try {
  test('hdl-strict', process.execPath, [join(roots[0],'bin/oreslang-hdl.mjs'),'--verify=strict'],
    'define dimension Time; define unit Second: Time; '+bounded, /E_VERIFY_UNSUPPORTED/, /output logic signed/);
  test('realtime-strict', process.execPath, [join(roots[1],'bin/atto-rt-compile.mjs'),'--verify=strict'],
    bounded, /E_VERIFY_UNSUPPORTED/, /int64_t atto_rt_entry/);
  test('mini-emit-object', join(roots[2],'driver'), ['emit-object'], scalar, /E_MINI_(?:PARSE|IMPORT)/);
  console.log(JSON.stringify({denied,controls:denied.length,rejections:3*denied.length}));
} finally { rmSync(tmp,{recursive:true,force:true}); }

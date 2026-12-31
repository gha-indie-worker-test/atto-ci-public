// Adapter for the C++ compiler in atto-source.llvm.
// Arguments: <oreslang-llvmc> <clang> <runtime sources or objects...>
// The cases need runtime/NativeStringRegion.c for stdio.
// `result` is the process exit status, so only 0 to 255 can be observed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function run(command, args) {
  const done = spawnSync(command, args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 16 << 20 });
  if (done.error) throw done.error;
  assert.equal(done.signal, null, `${command} was killed by ${done.signal}`);
  return done;
}

export default function adapter([compilerPath, clang, ...runtime]) {
  assert.ok(compilerPath && clang, 'llvm adapter needs paths to oreslang-llvmc and clang');
  const compiler = resolve(compilerPath);

  return ({ dir, entry }) => {
    const compiled = run(compiler, [join(dir, entry)]);
    if (compiled.status !== 0) {
      const text = compiled.stderr;
      assert.match(text, /^oreslang-llvmc: /m, `compiler failed without a diagnostic: ${text}`);
      // Older diagnostics have no code, or a longer *_UNSUPPORTED one.
      const code = /_UNSUPPORTED\b/.test(text) ? 'E_UNSUPPORTED' : text.match(/\bE_[A-Z0-9_]+\b/)?.[0];
      return { status: 'rejected', code: code ?? 'UNCODED', artifact: compiled.stdout !== '' };
    }
    const [ir, exe] = [join(dir, 'guest.ll'), join(dir, 'guest')];
    writeFileSync(ir, compiled.stdout);
    const linked = run(clang, ['-O0', '-Wno-override-module', ir, ...runtime.map((path) => resolve(path)), '-o', exe]);
    assert.equal(linked.status, 0, `link failed: ${linked.stderr}`);
    const guest = run(exe, []);
    return { status: 'ran', result: BigInt(guest.status), stdout: guest.stdout };
  };
}

// Adapter for atto-source.rs. Arguments: <attoc> [atto_compiler.wasm]
// attoc links one level of imports. Deeper graphs use the project linker in
// the wasm32 compiler and are not executed without the second argument.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

function execute(bytes) {
  const module = new WebAssembly.Module(bytes);
  let stdout = '';
  const host = { print_i64: (value) => { stdout += value; }, print_newline: () => { stdout += '\n'; } };
  const imports = {};
  for (const { module: space, name } of WebAssembly.Module.imports(module)) {
    assert.ok(name in host, `unexpected guest import ${name}`);
    (imports[space] ??= {})[name] = host[name];
  }
  const result = new WebAssembly.Instance(module, imports).exports.main();
  return { status: 'ran', result, stdout };
}

function rejected(text, artifact) {
  const code = text.match(/\bE_[A-Z0-9_]+\b/)?.[0];
  assert.ok(code, `compiler failed without a diagnostic: ${text}`);
  return { status: 'rejected', code, artifact };
}

function project(dir, entry) {
  const names = readdirSync(dir).filter((name) => name.endsWith('.atto'));
  const header = Buffer.alloc(8);
  header.write('ATP1');
  header.writeUInt16LE(names.length, 4);
  header.writeUInt16LE(names.indexOf(entry), 6);
  return Buffer.concat([header, ...names.flatMap((name) => {
    const [path, source, sizes] = [Buffer.from(name), readFileSync(join(dir, name)), Buffer.alloc(6)];
    sizes.writeUInt16LE(path.length);
    sizes.writeUInt32LE(source.length, 2);
    return [sizes, path, source];
  })]);
}

export default async function adapter([attocPath, wasmPath]) {
  assert.ok(attocPath, 'rust-wasm adapter needs a path to attoc');
  const attoc = resolve(attocPath);
  const api = wasmPath && (await WebAssembly.instantiate(readFileSync(wasmPath), {})).instance.exports;

  return ({ dir, entry, transitive }) => {
    if (transitive) {
      if (!api) return { status: 'unsupported', reason: 'needs atto_compiler.wasm' };
      const bytes = project(dir, entry);
      new Uint8Array(api.memory.buffer, api.input_ptr(), bytes.length).set(bytes);
      if (api.compile_project_transitive_v1(bytes.length) === 0) {
        return execute(new Uint8Array(api.memory.buffer, api.result_ptr(), api.result_length()).slice());
      }
      const text = Buffer.from(api.memory.buffer, api.error_ptr(), 512).toString('utf8').split('\0')[0];
      return rejected(text, api.result_length() !== 0);
    }
    const out = join(dir, 'guest.wasm');
    const built = spawnSync(attoc, [join(dir, entry), '-o', out], { encoding: 'utf8', timeout: 30_000 });
    if (built.error) throw built.error;
    assert.equal(built.signal, null, 'compiler was killed');
    if (built.status === 0) return execute(readFileSync(out));
    return rejected(built.stderr, existsSync(out));
  };
}

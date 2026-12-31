#!/usr/bin/env node
// Rust -> Wasm and Linux x64 LLVM native guest smoke adapters.
// Neither adapter independently certifies compiler provenance, runtime closure or release eligibility.
// Usage:
// node bin/run-full-aot-executable-gates.mjs \
//   --profile rust-source-wasm --attoc /repo/target/release/attoc \
//   --source-repo /repo --checkout-head <git SHA> \
//   --source-head <original PR git SHA> --source-tree <exact git tree SHA> \
//   --receipt /tmp/atto-aot-guest-receipt.json
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, realpathSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitBlobSha, validateContract } from './full-aot-execution-model.mjs';
import { requireLinuxX64Elf, expectedProcessExit } from './full-aot-native-elf.mjs';
import { requireCompleteNativeCases } from './full-aot-native-completion.mjs';
import { requireForgeGuestOutput } from './full-aot-forge-output.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(readFileSync(join(root, 'contracts/full-aot-executable-gates-v1.json'), 'utf8'));
const HEX40 = /^[0-9a-f]{40}$/;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function parseArgs(argv) {
  const args = {};
  const required = ['profile', 'attoc', 'source-repo', 'checkout-head', 'source-head', 'source-tree', 'receipt'];
  const valid = new Set([...required, 'source-original-tree', 'source-blob-lock', 'cxx']);
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!key?.startsWith('--') || !valid.has(key.slice(2)) ||
        argv[i + 1] === undefined || argv[i + 1].startsWith('--') ||
        Object.hasOwn(args, key.slice(2))) {
      throw new Error('invalid or duplicate CLI argument ' + String(key));
    }
    args[key.slice(2)] = argv[i + 1];
  }
  if (required.some(key => !Object.hasOwn(args, key))) {
    throw new Error('explicit profile, compiler, checkout, source SHA/tree and receipt are all required');
  }
  if (Boolean(args['source-original-tree']) !== Boolean(args['source-blob-lock'])) {
    throw new Error('subset mode requires both original source tree and exact source-blob lock');
  }
  for (const name of ['checkout-head', 'source-head', 'source-tree', 'source-original-tree']) {
    if (args[name] !== undefined && !HEX40.test(args[name])) {
      throw new Error('invalid expected SHA for ' + name);
    }
  }
  if (!['rust-source-wasm', 'llvm-native', 'forge-native'].includes(args.profile)) {
    throw new Error('AOT backend has no executable adapter yet: ' + args.profile);
  }
  if (args.profile !== 'rust-source-wasm' && (process.platform !== 'linux' || process.arch !== 'x64')) {
    throw new Error('native adapter supports only Linux x64');
  }
  if (args.profile !== 'rust-source-wasm' && args['source-blob-lock']) {
    throw new Error('native adapter requires full tree provenance');
  }
  if ((args.profile === 'forge-native') !== Object.hasOwn(args, 'cxx')) {
    throw new Error('Forge requires an explicit --cxx executable; other profiles do not accept it');
  }
  return args;
}

function run(binary, argv, opts = {}) {
  const p = spawnSync(binary, argv, {
    encoding: 'utf8', timeout: 60_000, maxBuffer: 2 << 20, ...opts,
  });
  if (p.error || p.status === null) throw new Error('could not execute ' + binary + ': ' + (p.error || p.signal));
  return p;
}

function git(dir, args) {
  const p = run('git', ['-C', dir, ...args]);
  assert.equal(p.status, 0, p.stderr);
  return p.stdout.trim();
}

function requireExactFixture(c) {
  const path = resolve(root, c.fixture);
  assert.ok(path.startsWith(root + sep), 'fixture path escaped checked-in repo');
  const contents = readFileSync(path);
  assert.equal(gitBlobSha(contents), c.git_blob_sha, c.id + ': fixture Git blob does not match plan');
  return path;
}

function compiledWasmCase(attoc, c, source, temp) {
  const first = join(temp, c.id + '.wasm');
  const second = join(temp, c.id + '-again.wasm');
  const r = run(attoc, [source, '-o', first]);
  assert.equal(r.status, 0, c.id + ': real compiler failed: ' + r.stderr);
  assert.equal(r.stdout, '', c.id + ': -o must not emit stdout');
  assert.ok(existsSync(first), c.id + ': missing compiled artifact');
  const code = readFileSync(first);
  assert.ok(WebAssembly.validate(code), c.id + ': artifact is not executable Wasm');
  const mod = new WebAssembly.Module(code);
  assert.deepEqual(WebAssembly.Module.imports(mod), [], c.id + ': forbidden guest import');
  const exports = WebAssembly.Module.exports(mod).map(e => e.name);
  assert.ok(exports.includes('main') && exports.includes('panic_code'), c.id + ': invalid guest ABI');
  const instance = new WebAssembly.Instance(mod, {});
  assert.equal(instance.exports.main(), BigInt(c.expected_main_i64), c.id + ': executed guest result mismatch');
  assert.equal(instance.exports.panic_code.value, 0, c.id + ': guest panicked');
  const repeat = run(attoc, [source, '-o', second]);
  assert.equal(repeat.status, 0, c.id + ': repeat compiler failure: ' + repeat.stderr);
  assert.deepEqual(readFileSync(second), code, c.id + ': codegen differs for same source');
  return { id: c.id, result: 'passed', guest_executed: true,
    source_blob_sha: c.git_blob_sha, artifact_sha256: sha256(code),
    main_i64: c.expected_main_i64, import_count: 0, deterministic: true };
}

function pathEntryExists(path) {
  try { lstatSync(path); return true; }
  catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}

function compiledNativeCase(attoc, c, source, temp) {
  const first = join(temp, c.id + '.elf');
  const second = join(temp, c.id + '-again.elf');
  const expected = expectedProcessExit(c.expected_main_i64);
  const pristine = readFileSync(source);
  const hashes = [];
  for (const artifact of [first, second]) {
    assert.ok(!pathEntryExists(artifact), c.id + ': stale artifact before compilation');
    const built = run(attoc, [source, '-o', artifact], { cwd: temp });
    assert.equal(built.status, 0, c.id + ': native compilation failed: ' + built.stderr);
    assert.ok(pathEntryExists(artifact) && lstatSync(artifact).isFile(), c.id + ': missing regular native executable');
    const image = readFileSync(artifact);
    requireLinuxX64Elf(image);
    const digest = sha256(image);
    const guest = run(artifact, [], { cwd: temp });
    assert.equal(guest.status, expected, c.id + ': native guest exit mismatch');
    assert.equal(guest.stdout, '', c.id + ': unexpected native guest stdout');
    assert.equal(guest.stderr, '', c.id + ': unexpected native guest stderr');
    assert.ok(lstatSync(artifact).isFile(), c.id + ': artifact replaced during execution');
    assert.equal(sha256(readFileSync(artifact)), digest, c.id + ': artifact changed during execution');
    assert.deepEqual(readFileSync(source), pristine, c.id + ': source mutated');
    hashes.push(digest);
  }
  assert.equal(hashes[0], hashes[1], c.id + ': native image differs on repeat compilation');
  return { id: c.id, result: 'passed', guest_executed: true,
    source_blob_sha: c.git_blob_sha, source_sha256: sha256(pristine),
    artifact_sha256: hashes[0], process_exit: expected,
    artifact_format: 'ELF64-x86_64', deterministic: true };
}

function compiledForgeCase(attoc, cxx, repo, c, source, temp) {
  const cpp = join(temp, c.id + '.cpp');
  const artifact = join(temp, c.id + '.elf');
  const pristine = readFileSync(source);
  const cppHashes = [], binaryHashes = [];
  // Reuse the same isolated output filename for both compilations: some
  // native toolchains embed the translation unit basename in ELF metadata.
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.ok(!pathEntryExists(cpp) && !pathEntryExists(artifact), c.id + ': stale Forge output');
    const emitted = run(attoc, [source, '-o', cpp], { cwd: temp });
    assert.equal(emitted.status, 0, c.id + ': Forge source lowering failed: ' + emitted.stderr);
    assert.ok(lstatSync(cpp).isFile(), c.id + ': missing regular generated C++');
    const cppHash = sha256(readFileSync(cpp));
    const linked = run(cxx, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-O2',
      '-I' + join(repo, 'include'), cpp, '-o', artifact], { cwd: temp });
    assert.equal(linked.status, 0, c.id + ': generated C++ link failed: ' + linked.stderr);
    assert.ok(lstatSync(artifact).isFile(), c.id + ': missing regular native executable');
    const image = readFileSync(artifact);
    requireLinuxX64Elf(image);
    const digest = sha256(image);
    const guest = run(artifact, [], { cwd: temp });
    requireForgeGuestOutput(c.expected_main_i64, guest.status, guest.stdout, guest.stderr);
    assert.ok(lstatSync(cpp).isFile() && lstatSync(artifact).isFile(), c.id + ': output entry replaced');
    assert.equal(sha256(readFileSync(cpp)), cppHash, c.id + ': generated source changed');
    assert.equal(sha256(readFileSync(artifact)), digest, c.id + ': executable changed');
    assert.deepEqual(readFileSync(source), pristine, c.id + ': fixture mutated');
    cppHashes.push(cppHash);
    binaryHashes.push(digest);
    rmSync(cpp); rmSync(artifact);
  }
  assert.equal(cppHashes[0], cppHashes[1], c.id + ': nondeterministic generated C++');
  assert.equal(binaryHashes[0], binaryHashes[1], c.id + ': nondeterministic native binary');
  return {id:c.id, result:'passed', guest_executed:true, source_blob_sha:c.git_blob_sha,
    source_sha256:sha256(pristine), artifact_sha256:binaryHashes[0], generated_cpp_sha256:cppHashes[0],
    process_exit:0, main_i64:c.expected_main_i64, artifact_format:'ELF64-x86_64', deterministic:true};
}

function rejectedCase(attoc, c, source, temp, native = false, forge = false) {
  let firstCode;
  for (let attempt = 0; attempt < 2; attempt++) {
    const artifact = join(temp, c.id + '-attempt-' + attempt + (forge ? '.cpp' : native ? '.elf' : '.wasm'));
    assert.ok(!pathEntryExists(artifact), c.id + ': stale negative output');
    const result = run(attoc, [source, '-o', artifact], native ? { cwd: temp } : {});
    assert.equal(result.status, forge ? 2 : 1, c.id + ': unsupported source unexpectedly admitted');
    assert.equal(result.stdout, '', c.id + ': rejected compilation emitted bytes to stdout');
    assert.ok(!pathEntryExists(artifact), c.id + ': compiler left an artifact entry after rejection');
    const match = result.stderr.match(/\bE_[A-Z0-9_]+\b/);
    assert.ok(match, c.id + ': no stable diagnostic code: ' + result.stderr);
    if (firstCode) assert.equal(match[0], firstCode, c.id + ': nondeterministic rejection');
    firstCode = match[0];
  }
  return { id: c.id, result: 'passed', guest_executed: false,
    source_blob_sha: c.git_blob_sha, no_artifact: true, diagnostic_code: firstCode };
}

function main() {
  const cases = validateContract(manifest);
  const params = parseArgs(process.argv.slice(2));
  const forge = params.profile === 'forge-native';
  const native = forge || params.profile === 'llvm-native';
  const repo = realpathSync(resolve(params['source-repo']));
  const attoc = realpathSync(resolve(params.attoc));
  const receipt = resolve(params.receipt);
  const cxx = forge ? realpathSync(resolve(params.cxx)) : null;
  const cxxHash = forge ? sha256(readFileSync(cxx)) : null;
  assert.ok(attoc.startsWith(repo + sep), 'compiler executable must be inside exact checkout');
  assert.ok(!pathEntryExists(receipt), 'refuse to overwrite an existing evidence receipt');
  assert.equal(git(repo, ['rev-parse', 'HEAD']), params['checkout-head'], 'checkout SHA mismatch');
  if (native) {
    assert.equal(git(repo, ['status', '--porcelain', '--untracked-files=normal']), '', 'dirty compiler checkout');
  }
  const checkoutTree = git(repo, ['rev-parse', 'HEAD^{tree}']);
  assert.equal(checkoutTree, params['source-tree'], 'exact checkout tree mismatch');
  // In a full-tree mirror, checkoutTree must equal the original source tree.
  // A source-blob-locked build subset is a deliberately weaker proof mode:
  // verify every compiler input blob and keep both original and checkout trees.
  let originalTree = checkoutTree;
  let provenanceMode = 'full_tree_sha_equivalent';
  let lockFileSha256 = null;
  let verifiedSourceBlobCount = null;
  if (params['source-original-tree']) {
    originalTree = params['source-original-tree'];
    provenanceMode = 'source_blob_pinned_subset_not_full_tree';
    const lockPath = realpathSync(resolve(params['source-blob-lock']));
    assert.ok(lockPath.startsWith(repo + sep), 'blob lock must belong to local checkout');
    const lockData = readFileSync(lockPath);
    lockFileSha256 = sha256(lockData);
    const lines = lockData.toString('utf8').split('\n');
    assert.ok(lines.some(line => line.startsWith('# Source ') &&
      line.endsWith('head: ' + params['source-head'])), 'blob lock is for a different source PR');
    assert.ok(lines.includes('# Original complete source tree: ' + originalTree),
      'blob lock is for a different original Git tree');
    const seenPaths = new Set();
    let count = 0;
    for (const line of lines) {
      if (!line || line.startsWith('#')) continue;
      const columns = line.split('\t');
      assert.equal(columns.length, 2, 'malformed source blob lock entry');
      const [expectedSha, relative] = columns;
      assert.ok(HEX40.test(expectedSha) && relative && !relative.includes('..') &&
        !relative.includes('\\'), 'untrusted source lock path/SHA');
      assert.ok(!seenPaths.has(relative), 'duplicate source lock path');
      seenPaths.add(relative);
      const path = resolve(repo, relative);
      assert.ok(path.startsWith(repo + sep), 'source lock path escaped checkout');
      assert.equal(gitBlobSha(readFileSync(path)), expectedSha,
        'source blob does not match original source: ' + relative);
      count++;
    }
    assert.ok(count >= 35, 'source-blob-pinned subset missing compiler inputs');
    verifiedSourceBlobCount = count;
  }
  // Original source PR head is a separate provenance input.
  const compilerHash = sha256(readFileSync(attoc));
  const temp = mkdtempSync(join(tmpdir(), 'atto-full-aot-exec-'));
  const results = [];
  try {
    for (const c of cases) {
      const src = requireExactFixture(c);
      results.push(c.kind === 'compiled_guest'
        ? (forge ? compiledForgeCase(attoc, cxx, repo, c, src, temp) : native ? compiledNativeCase(attoc, c, src, temp) : compiledWasmCase(attoc, c, src, temp))
        : rejectedCase(attoc, c, src, temp, native, forge));
      requireExactFixture(c);
    }
    assert.equal(sha256(readFileSync(attoc)), compilerHash, 'compiler changed during execution');
    if (native) {
      requireCompleteNativeCases(cases, results, params.profile);
      if (forge) assert.equal(sha256(readFileSync(cxx)), cxxHash, 'C++ compiler changed during execution');
      for (const c of cases) requireExactFixture(c);
      assert.equal(git(repo, ['status', '--porcelain', '--untracked-files=normal']), '', 'compiler checkout changed');
      assert.equal(git(repo, ['rev-parse', 'HEAD']), params['checkout-head'], 'compiler head changed');
    }
    const output = {
      schema: 'atto.full-aot-execution-receipt.v1',
      profile: params.profile,
      status: native ? 'executed_native_guest_smokes_not_release_certified' : 'executed_guest_smokes_not_native_aot_certified',
      compiler_source_head_sha: params['source-head'],
      compiler_checkout_head_sha: params['checkout-head'],
      compiler_source_tree_sha: originalTree,
      compiler_checkout_tree_sha: checkoutTree,
      compiler_provenance_mode: provenanceMode,
      verified_source_blob_count: verifiedSourceBlobCount,
      source_blob_lock_sha256: lockFileSha256,
      compiler_executable_sha256: compilerHash,
      ...(forge ? {linker_driver_sha256:cxxHash} : {}),
      actual_invocation: forge ? 'forge_scalar <source.atto> -o <guest.cpp>; c++ -std=c++20 -O2 -I<checkout/include> <guest.cpp> -o <guest.elf>; execute guest.elf directly' : native ? 'atto-llvm <source.atto> -o <guest.elf>; execute guest.elf directly' : 'native attoc -o <guest.wasm>; WebAssembly.Instance(...).exports.main()',
      runtime_engine_jit_policy: native ? 'not-independently-verified' : 'engine-dependent',
      ...(native ? { native_target: 'linux-x64', toolchain_free_execution_verified: false, linked_dependency_inventory_verified: false, native_guest_executed: true } : {}),
      native_aot_proven: false,
      independent_provenance_check_required: true,
      guest_executed: true,
      cases: results,
    };
    writeFileSync(receipt, JSON.stringify(output, null, 2) + '\n', { flag: 'wx' });
    process.stdout.write(JSON.stringify({ status: output.status, cases: results.length, receipt }) + '\n');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
try {
  main();
} catch (e) {
  console.error('AOT executable gate FAILED (no pass receipt): ' + (e.stack || e));
  process.exitCode = 1;
}

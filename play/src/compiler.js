/** Browser bridge for compiler ABI v2 (atto-source.rs). No JS source evaluator or transpiler. */
export const COMPILER_ABI = 2;
const MAX_GUEST_BYTES = 1 << 20;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const roundTrip = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export const MAX_PROJECT_FILES = 16;

export function isProjectSourcePath(path) {
  return typeof path === 'string' && path.length <= 256 && path.endsWith('.atto') &&
    path.split('/').every(part => part && !/[^A-Za-z0-9_.-]/.test(part) && part !== '.' && part !== '..') &&
    path.split('/').at(-1).length > 5;
}

// ATP1 length-framed project request. Paths are canonical ASCII logical
// project-relative .atto files, not URLs. Never flatten or rewrite source.
export function encodeProjectV1(files, entry, capacity = 65536) {
  if (!Number.isSafeInteger(capacity) || capacity < 8 || capacity > 65536)
    throw new RangeError('E_SOURCE_LIMIT: invalid project capacity');
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_PROJECT_FILES ||
      !Number.isInteger(entry) || entry < 0 || entry >= files.length)
    throw new TypeError('E_PROJECT_FORMAT: invalid file count or entry index');
  const names = new Set(), records = [];
  let length = 8;
  for (const record of files) {
    if (!Array.isArray(record) || record.length !== 2 ||
        typeof record[0] !== 'string' || typeof record[1] !== 'string')
      throw new TypeError('E_PROJECT_FORMAT: expected [path, source] records');
    const [path, source] = record;
    if (!isProjectSourcePath(path))
      throw new TypeError('E_IMPORT_PATH: invalid canonical project file path');
    if (names.has(path)) throw new TypeError('E_DUPLICATE: duplicate project file path');
    names.add(path);
    // A UTF-8 encoding cannot use fewer bytes than UTF-16 code units for a
    // well-formed string. Reject oversized inputs before allocating a buffer.
    if (length + 6 + path.length + source.length > capacity)
      throw new RangeError('E_SOURCE_LIMIT: project request exceeds input capacity');
    const p = encoder.encode(path), s = encoder.encode(source);
    // Reject unpaired UTF-16 surrogates rather than silently compiling U+FFFD.
    // ignoreBOM preserves a leading U+FEFF in the round trip.
    if (roundTrip.decode(s) !== source)
      throw new TypeError('E_UTF8: invalid source string');
    length += 6 + p.length + s.length;
    if (length > capacity) throw new RangeError('E_SOURCE_LIMIT: project request exceeds input capacity');
    records.push([p,s]);
  }
  const bytes = new Uint8Array(length), view = new DataView(bytes.buffer);
  bytes.set([65,84,80,49]); view.setUint16(4, records.length, true); view.setUint16(6, entry, true);
  let offset = 8;
  for (const [p,s] of records) {
    view.setUint16(offset, p.length, true); view.setUint32(offset+2, s.length, true);
    offset += 6; bytes.set(p,offset); offset += p.length;
    bytes.set(s,offset); offset += s.length;
  }
  return bytes;
}

// ATM1 embeds the editable manifest as UTF-8 plus the original ATP1 frame.
export function encodeProjectPackageV1(files, entry, manifest, capacity = 65536) {
  if (typeof manifest !== 'string' || manifest.length > 8192)
    throw new TypeError('E_MANIFEST: .atto.pkg.toml must be text no larger than 8 KiB');
  const metadata = encoder.encode(manifest);
  if (metadata.length > 8192 || roundTrip.decode(metadata) !== manifest)
    throw new TypeError('E_MANIFEST: .atto.pkg.toml must be valid UTF-8 no larger than 8 KiB');
  if (!Number.isSafeInteger(capacity) || capacity > 65536 || capacity < 14 + metadata.length)
    throw new RangeError('E_SOURCE_LIMIT: project request exceeds input capacity');
  const frame = encodeProjectV1(files, entry, capacity - 6 - metadata.length);
  const request = new Uint8Array(6 + metadata.length + frame.length);
  request.set([65, 84, 77, 49]);
  new DataView(request.buffer).setUint16(4, metadata.length, true);
  request.set(metadata, 6);
  request.set(frame, 6 + metadata.length);
  return request;
}

// Optional ATP1 diagnostic extension: 0 means unknown, otherwise a
// one-based ordinal in the exact serialized request (not sorted paths).
export function decodeProjectErrorFileV1(ordinal, count) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_PROJECT_FILES ||
      !Number.isInteger(ordinal) || ordinal < 0 || ordinal > count)
    throw new Error('Compiler project diagnostic ordinal out of bounds');
  return ordinal === 0 ? null : ordinal - 1;
}

// Rust lexer columns count Unicode scalar values, including tab and CR,
// with LF as the sole line separator. DOM selection offsets count UTF-16.
// Return null rather than clamping invalid coordinates to a different token.
export function projectDiagnosticOffset(source, line, column) {
  if (typeof source !== 'string' || !Number.isInteger(line) || line < 1 ||
      !Number.isInteger(column) || column < 1) return null;
  let start = 0;
  for (let n = 1; n < line; n++) {
    const end = source.indexOf('\n', start);
    if (end === -1) return null;
    start = end + 1;
  }
  const end = source.indexOf('\n', start);
  const text = source.slice(start, end === -1 ? source.length : end);
  let offset = start, remaining = column - 1;
  for (const scalar of text) {
    if (remaining === 0) return offset;
    offset += scalar.length;
    remaining--;
  }
  return remaining === 0 ? offset : null;
}

export function readCompilerError(memory, address) {
  const bytes = new Uint8Array(memory.buffer);
  if (!Number.isSafeInteger(address) || address < 0 || address >= bytes.length) {
    throw new Error('Compiler diagnostic pointer out of bounds');
  }
  const limit = Math.min(bytes.length, address + 512);
  let end = address;
  while (end < limit && bytes[end]) end++;
  return decoder.decode(bytes.subarray(address, end));
}

/** Refuse compiler bytes that differ from the vendored, receipted artifact. */
export async function verifyCompilerBytes(bytes, expectedSha256, expectedLength) {
  if (bytes.byteLength !== expectedLength) throw new Error('Compiler integrity check failed (size)');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== expectedSha256) throw new Error('Compiler integrity check failed (sha256)');
}

export async function createCompiler(compilerBytes) {
  if (!WebAssembly.validate(compilerBytes)) throw new Error('Compiler is not valid WebAssembly');
  const { instance } = await WebAssembly.instantiate(compilerBytes, {});
  const api = instance.exports;
  if (!api.memory || typeof api.compile !== 'function' || typeof api.abi_version !== 'function' || api.abi_version() !== COMPILER_ABI) {
    throw new Error('Compiler ABI mismatch');
  }
  const capacity = api.input_capacity();
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 65536) throw new Error('Invalid compiler source capacity');
  // A trap inside the compiler leaves its internal state undefined, so an
  // instance that trapped once is never used again.
  let poisoned = null;
  function assertHealthy() {
    if (poisoned) throw new Error(`Compiler instance unusable after an internal fault (${poisoned})`);
  }
  function diagnostic(message) {
    return { ok: false, diagnostics: [{ line: 1, column: 1, message }] };
  }
  function compileBytes(bytes, invoke, projectCount = null) {
    assertHealthy();
      // Any internal ABI/memory fault invalidates this compiler instance.
      // Ordinary positioned source diagnostics do not poison it.
      try {
        const pointer = api.input_ptr();
        if (pointer < 0 || pointer + bytes.length >= api.memory.buffer.byteLength) throw new Error('Compiler input memory bounds violated');
        new Uint8Array(api.memory.buffer, pointer, bytes.length).set(bytes);
        let status;
        try { status = invoke(bytes.length); }
        catch (error) { poisoned = error.message; throw new Error(`Compiler internal fault: ${error.message}`); }
        if (status !== 0) {
          const diagnostic = {
            line: api.error_line_number(),
            column: api.error_column_number(),
            message: readCompilerError(api.memory, api.error_ptr()) || 'E_COMPILER: unspecified compilation error'
          };
          if (api.result_length() !== 0) throw new Error('Compiler published artifact on error');
          if (projectCount !== null && typeof api.project_error_file_v1 === 'function') {
            const index = decodeProjectErrorFileV1(api.project_error_file_v1(), projectCount);
            if (index !== null) diagnostic.fileIndex = index;
          }
          return { ok: false, diagnostics: [diagnostic] };
        }
        const length = api.result_length();
        const outPtr = api.result_ptr();
        if (length < 8 || length > MAX_GUEST_BYTES || outPtr < 0 || outPtr + length > api.memory.buffer.byteLength) {
          throw new Error('Compiler output memory bounds violated');
        }
        const wasm = new Uint8Array(api.memory.buffer, outPtr, length).slice();
        if (!WebAssembly.validate(wasm)) throw new Error('Compiler emitted invalid WebAssembly');
        return { ok: true, wasm, diagnostics: [] };
      } catch (error) {
        poisoned = error?.message || String(error);
        throw error;
      }
  }
  return {
    supportsProjectV1: typeof api.compile_project_v1 === 'function',
    supportsProjectTransitiveV1: typeof api.compile_project_v1 === 'function' && typeof api.compile_project_transitive_v1 === 'function',
    supportsProjectPackageV1: typeof api.compile_project_package_v1 === 'function',
    compile(source) {
      assertHealthy();
      if (typeof source !== 'string') throw new TypeError('source must be a string');
      const bytes = encoder.encode(source);
      if (bytes.length > capacity) return diagnostic(`E_SOURCE_LIMIT: source exceeds ${capacity} UTF-8 bytes`);
      return compileBytes(bytes, length => api.compile(length));
    },
    compileProject(files, entry = 0) {
      assertHealthy();
      if (typeof api.compile_project_v1 !== 'function')
        return diagnostic('E_PROJECT_UNSUPPORTED: pinned compiler has no project file-map ABI');
      let bytes;
      try { bytes = encodeProjectV1(files, entry, capacity); }
      catch (error) { return diagnostic(error.message); }
      return compileBytes(bytes, length => api.compile_project_v1(length), bytes[4] | (bytes[5] << 8));
    },
    compileProjectTransitive(files, entry = 0) {
      assertHealthy();
      if (typeof api.compile_project_v1 !== 'function' || typeof api.compile_project_transitive_v1 !== 'function')
        return diagnostic('E_PROJECT_UNSUPPORTED: pinned compiler has no transitive project ABI');
      let bytes;
      try { bytes = encodeProjectV1(files, entry, capacity); }
      catch (error) { return diagnostic(error.message); }
      return compileBytes(bytes, length => api.compile_project_transitive_v1(length), bytes[4] | (bytes[5] << 8));
    },
    compileProjectPackage(files, entry, manifest) {
      assertHealthy();
      if (typeof api.compile_project_package_v1 !== 'function')
        return diagnostic('E_PROJECT_UNSUPPORTED: pinned compiler has no package manifest ABI');
      let bytes;
      try { bytes = encodeProjectPackageV1(files, entry, manifest, capacity); }
      catch (error) { return diagnostic(error.message); }
      return compileBytes(bytes, length => api.compile_project_package_v1(length));
    }
  };
}

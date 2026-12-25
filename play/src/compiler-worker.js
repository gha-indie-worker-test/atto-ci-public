import { createCompiler, verifyCompilerBytes } from './compiler.js';
import { taskGuestAbi } from './ores-vm.js';
import { COMPILER_SHA256, COMPILER_BYTES } from './compiler-pin.js';
// The URL carries the pinned digest, so an HTTP-cached copy of an older
// compiler is never reused after a redeploy; the bytes are verified anyway.
const COMPILER_URL = new URL(`../public/atto_compiler.wasm?sha256=${COMPILER_SHA256.slice(0, 16)}`, import.meta.url);
let compilerPromise;
self.onmessage = async ({ data }) => {
  try {
    if (!compilerPromise) {
      compilerPromise = fetch(COMPILER_URL, { cache: 'force-cache', credentials: 'omit' })
        .then(async response => {
          if (!response.ok) throw new Error(`Compiler download failed (${response.status})`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          await verifyCompilerBytes(bytes, COMPILER_SHA256, COMPILER_BYTES);
          return createCompiler(bytes);
        });
    }
    const compiler = await compilerPromise;
    if (data?.kind === 'project-capability-v1') {
      let groupedProfile = null;
      if (compiler.supportsProjectPackageV1 && data.groupedImports?.package
          && compiler.compileProjectPackage(data.groupedImports.package, 0, data.manifest).ok) {
        groupedProfile = 'package';
      } else if (compiler.supportsProjectV1 && data.groupedImports?.direct
          && compiler.compileProject(data.groupedImports.direct, 0).ok) {
        groupedProfile = 'direct';
      }
      self.postMessage({ ok: true, supportsProjectV1: compiler.supportsProjectV1,
        supportsProjectTransitiveV1: compiler.supportsProjectTransitiveV1,
        supportsProjectPackageV1: compiler.supportsProjectPackageV1, groupedProfile });
      return;
    }
    let compiled;
    switch (data?.kind) {
      case 'project-v1': compiled = compiler.compileProject(data.files, data.entry); break;
      case 'project-transitive-v1': compiled = compiler.compileProjectTransitive(data.files, data.entry); break;
      case 'project-package-v1': compiled = compiler.compileProjectPackage(data.files, data.entry, data.manifest); break;
      default: compiled = compiler.compile(data.source);
    }
    if (compiled.ok) {
      // Classify the emitted module, never the source text or a guest-provided duration.
      // Keep this validation off the UI thread; the runner independently admits the ABI.
      const taskGuest = taskGuestAbi(await WebAssembly.compile(compiled.wasm));
      self.postMessage({ ok: true, wasm: compiled.wasm, taskGuest }, [compiled.wasm.buffer]);
    } else {
      self.postMessage({ ok: false, diagnostics: compiled.diagnostics });
    }
  } catch (error) {
    self.postMessage({ ok: false, diagnostics: [{ line: 1, column: 1, message: `E_HOST: ${error.message}` }] });
  }
};

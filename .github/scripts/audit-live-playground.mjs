/**
 * Read-only HTTPS postflight for the publicly deployed AttoLang playground.
 * PASS is only live HTTP / deployed-asset verification; it does NOT certify
 * admin settings, reviews, tenant isolation or unpublished compiler source.
 */
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { ASSETS, PUBLICATION_ASSETS, maxAssetBytes } from './package-playground.mjs';

export const PUBLIC_ORIGIN = 'https://atto-lang.org';
export const FORBIDDEN = Object.freeze([
  '/play/tests/actor-event-loop-progress.test.mjs',
  '/play/tests/dyn-owned-candidate.test.mjs',
  '/play/tests/actor-ready-pipeline-preview.test.mjs',
  '/play/tests/with-where-preview-contract.test.mjs',
  '/play/BUILD_RECEIPT.md',
  '/play/package.json',
  '/play/package-lock.json',
  '/play/tests/actor-abi-version.test.mjs',
  '/play/tests/actor-host.test.mjs',
  '/play/tests/actor-state-access.test.mjs',
  '/play/tests/actor-pipe-v3-wasm.test.mjs',
  '/play/tests/actor-pipeline-v3-candidate-gate.test.mjs',
  '/play/tests/actor-wasm32-isolation.test.mjs',
  '/play/tests/browser-e2e.mjs',
  '/play/tests/browser-project-e2e.mjs',
  '/play/tests/project-compiler-candidate.mjs',
  '/play/tests/project-compiler-transport.test.mjs',
  '/play/tests/project-save.test.mjs',
  '/play/tests/project-save-bounded.test.mjs',
  '/play/tests/project-rename.test.mjs',
  '/play/tests/project-zip-unicode.test.mjs',
  '/play/docs/BROWSER_FETCH_ABI.html',
  '/play/docs/BROWSER_FETCH_ABI.md',
  '/play/docs/BROWSER_HTTP_RESUME_V1.html',
  '/play/docs/BROWSER_HTTP_RESUME_V1.md',
  '/play/tests/browser-http-abi-v1.test.mjs',
  '/play/src/browser-http-abi-v1.js',
  '/play/src/browser-fetch-capability.js',
  '/play/tests/browser-fetch-capability.test.mjs',
  '/play/tests/browser-scalar-v1-parity.test.mjs',
  '/play/tests/browser-smoke.mjs',
  '/play/tests/callable-type-arrow-contract.test.mjs',
  '/play/tests/closures-functors-compiler-gate.test.mjs',
  '/play/tests/candidate-gate.test.mjs',
  '/play/tests/closure-release-candidate.test.mjs',
  '/play/tests/callable-receiver-canonicalization-preview.test.mjs',
  '/play/tests/channel-bounded-preview.test.mjs',
  '/play/tests/compiler.test.mjs',
  '/play/tests/canonical-arithmetic-parity-preview.test.mjs',
  '/play/tests/standalone-function-calls-guest.test.mjs',
  '/play/tests/pointer-showcase-regression.test.mjs',
  '/play/tests/browser-labs.test.mjs',
  '/play/tests/lab-cases.json',
  '/play/tests/browser-programs.test.mjs',
  '/play/tests/program-cases.json',
  '/play/tests/program-harness.mjs',
  '/play/tests/borrow-range-cases.json',
  '/play/tests/design-patterns.test.mjs',
  '/play/tests/editor-themes.test.mjs',
  '/play/tests/design-pattern-catalog.test.mjs',
  '/play/pattern-catalog.json',
  '/play/tests/example-catalog.test.mjs',
  '/play/tests/example-search.test.mjs',
  '/play/tests/pattern-depth.test.mjs',
  '/play/tests/homepage-example-links.test.mjs',
  '/play/tests/ifnot-unless-guard-preview.test.mjs',
  '/play/tests/collection-literal-gallery.test.mjs',
  '/play/tests/immutable-collection-gallery.test.mjs',
  '/play/tests/new-language-previews.test.mjs',
  '/play/tests/expanded-language-previews.test.mjs',
  '/play/tests/result-option-explicit-return.test.mjs',
  '/play/tests/modern-syntax-gallery.test.mjs',
  '/play/tests/typed-supervisor-adt-preview.test.mjs',
  '/play/tests/select-plans-preview.test.mjs',
  '/play/tests/lexical-pure-candidate-gate.test.mjs',
  '/play/tests/lambda-const-fnc-contract.test.mjs',
  '/play/tests/example-backend-profile.test.mjs',
  '/play/tests/formatter-wasm.test.mjs',
  '/play/tests/guest-import-abi.test.mjs',
  '/play/tests/pinned-preview-admission.test.mjs',
  '/play/tests/promoted-preview-checks.mjs',
  '/play/tests/conditional-return-preview.test.mjs',
  '/play/tests/program-library-idb.test.mjs',
  '/play/src/recovery-lab.js',
  '/play/tests/recovery-lab-server.mjs',
  '/play/tests/trap-result-preview-contract.test.mjs',
  '/play/tests/override-annotation-preview.test.mjs',
  '/play/tests/rx-interop-preview.test.mjs',
  '/play/tests/saved-programs.test.mjs',
  '/play/tests/program-picker-fencing.test.mjs',
  '/play/tests/saved-programs-model.test.mjs',
  '/play/tests/showcase-deep-links.test.mjs',
  '/play/tools/serve.mjs',
  '/play/docs/DESIGN_PATTERNS.md',
  '/play/docs/DESIGN_PATTERNS.html',
  '/play/docs/BACKEND_MAP.md',
  '/play/docs/CANONICAL_ARITHMETIC_AND_OPERATOR_ADMISSION.md',
  '/play/docs/CANONICAL_ARITHMETIC_AND_OPERATOR_ADMISSION.html',
  '/play/docs/EXAMPLE_BACKEND_PARITY.md',
  '/play/docs/CONTRACT_CONFORMANCE_MATRIX.md',
  '/play/docs/CONTRACT_CONFORMANCE_MATRIX.html',
  '/play/docs/STDOUT_ADMISSION.md',
  '/play/docs/CLOSURES_RELEASE_GATE.html',
  '/play/docs/BACKEND_MAP.html',
  '/play/docs/EXAMPLE_BACKEND_PARITY.html',
  '/play/docs/STDOUT_ADMISSION.html',
  '/play/tests/dev-server.test.mjs',
  '/play/tests/showcase-catalog.test.mjs',
  '/play/tests/stdio-admission.test.mjs',
  '/play/tests/syntax-highlight.test.mjs',
  '/play/tests/tenant-node-lifetime.test.mjs',
  '/play/tests/tenant-node.test.mjs',
  '/play/tests/tenant-session-retirement.test.mjs',
  '/play/tests/tenant-session-termination-fence.test.mjs',
  '/play/tests/tenant-session.test.mjs',
  '/play/tests/state-runtime.test.mjs',
  '/play/tests/state-guest-admission.test.mjs',
  '/play/tests/state-runtime-hardening.test.mjs',
  '/play/tests/tenant-termination-fence.test.mjs',
  '/play/tests/ownership-compiler-candidate.test.mjs',
  '/play/tests/trap-compiler-candidate.test.mjs',
  '/play/tests/trap-preview-contract.test.mjs',
  '/play/tests/typed-lambda-comma-compiler-gate.test.mjs',
  '/play/tests/type-language-previews.test.mjs',
  '/play/tests/ownership-language-previews.test.mjs',
  '/play/tests/ores-carrier.test.mjs',
  '/play/tests/ores-vm-guest.test.mjs',
  '/play/tests/ores-vm.test.mjs',
  '/play/tests/reactor-nearest-timer.smt2',
  '/play/tests/reactor-timer-induction.smt2',
  '/play/tests/advanced-borrow-previews.test.mjs',
  '/play/tests/ui.test.mjs',
  '/play/tests/verified-candidate-profiles.test.mjs',
  '/play/tests/wasm-memory-admission.test.mjs',
  '/play/tests/worker-task.test.mjs',
  '/play/tests/lifecycle-reference-model.test.mjs',
  '/play/scripts/vendor-compiler.sh',
  '/play/tests/vendor-compiler-entrypoint.test.mjs',
  '/play/tools/verify-actor-pipeline-v3-candidate.mjs',
  '/play/tools/verify-compiler-candidate.mjs',
  '/play/release-candidates/2026-11-15-ownership-rust-wasm.json',
  '/play/release-candidates/2026-11-13-actor-pipeline-v3-rust-wasm.json',
  '/play/release-candidates/2026-11-13-rust-wasm.json',
  '/play/release-candidates/2026-11-13-rust-wasm-trap.json',
  '/play/release-candidates/2026-11-13-trap-eh-rust-wasm.json',
  '/play/release-candidates/2026-11-15-lexical-pure-rust-wasm.json',
  '/play/release-candidates/2026-11-15-callable-class-mtd-rust-wasm.json',
  '/play/release-candidates/2026-11-15-closures-functors-rust-wasm.json',
  '/play/docs/CLOSURES_RELEASE_GATE.md',
  '/play/release-candidates/fixtures/172-erlang-callable-bodies.atto',
  '/play/release-candidates/fixtures/173-erlang-class-mtd.atto',
  '/play/tests/callable-compiler-candidate-gate.test.mjs',
  '/play/tests/defer-recover-preview.test.mjs',
  '/play/tests/failure-capabilities-preview.test.mjs',
  '/survey-apps-script/Code.gs',
  '/survey-apps-script/appsscript.json',
  '/survey-apps-script/README.md',
  '/survey-apps-script/README.html',
  '/.github/workflows/approved-playground-pages.yml'
]);
const packaged = new Set([...ASSETS.map(asset => '/play/' + asset), ...PUBLICATION_ASSETS.map(asset => '/' + asset)]);
if (new Set(FORBIDDEN).size !== FORBIDDEN.length ||
    FORBIDDEN.some(path => packaged.has(path))) {
  throw new Error('NOT_CERTIFIED: forbidden URL overlaps the canonical release allowlist');
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = (s, n) => typeof s === 'string' &&
  new RegExp('^[0-9a-f]{' + n + '}$').test(s);
// Reject misleading MIME prefixes or bogus hints in header parameters.
const mime = response => {
  const value = response.headers?.get?.('content-type');
  return typeof value === 'string' ? value.split(';', 1)[0].trim().toLowerCase() : '';
};
export const JS_MIME = new Set([
  'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript'
]);

// An untrusted public server must not be able to force unbounded audit memory.
async function boundedBody(response, maxBytes, path) {
  const length = response.headers?.get?.('content-length');
  // Node fetch transparently decodes gzip/br/deflate while retaining the
  // wire Content-Length header. Always hash and bound the decoded bytes.
  const encoding = (response.headers?.get?.('content-encoding') || '').trim().toLowerCase();
  const compressed = ['gzip', 'br', 'deflate'].includes(encoding);
  if (encoding && encoding !== 'identity' && !compressed)
    throw new Error('NOT_CERTIFIED: unsupported Content-Encoding ' + path);
  if (length !== null && length !== undefined &&
      (!/^(0|[1-9][0-9]*)$/.test(length.trim()) ||
       !Number.isSafeInteger(Number(length)) || Number(length) > maxBytes)) {
    throw new Error('NOT_CERTIFIED: invalid/oversized Content-Length ' + path);
  }
  if (!response.body || typeof response.body.getReader !== 'function')
    throw new Error('NOT_CERTIFIED: missing readable response body ' + path);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array))
        throw new Error('NOT_CERTIFIED: malformed streamed response ' + path);
      total += value.byteLength;
      if (total > maxBytes)
        throw new Error('NOT_CERTIFIED: oversized response ' + path);
      chunks.push(value);
    }
    if (!compressed && length !== null && length !== undefined && Number(length) !== total)
      throw new Error('NOT_CERTIFIED: inconsistent Content-Length ' + path);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

// Pure response admission, shared by live audit and finite-domain regression.
export function classifyCreateAlias(alias,origin,status,redirected,location,contentType) {
  if (redirected === true || !Number.isInteger(status)) return 'reject';
  const targets = alias === '/play/create' ? ['/play/create/'] :
    alias === '/play?create' ? ['/play/?create','/play/?create='] : [];
  if (!targets.length) return 'reject';
  if ([301,302,307,308].includes(status))
    return targets.some(target => location === target || location === origin + target) ? 'redirect' : 'reject';
  return status === 200 && contentType === 'text/html' ? 'html' : 'reject';
}

export async function auditLivePlayground({
  fetchImpl = fetch,
  origin = PUBLIC_ORIGIN,
  expectedCommit,
  approvedCompilerSha256
} = {}) {
  if (origin !== PUBLIC_ORIGIN) throw new Error('NOT_CERTIFIED: unexpected public origin');
  if (!hex(expectedCommit, 40))
    throw new Error('NOT_CERTIFIED: exact source commit is required');
  // Authorization and exposure are independent checks. A missing reviewer-
  // approved digest must block certification, but must not blind the auditor
  // to a branch-published test file or secret that is already publicly served.
  const approvedDigestPresent = hex(approvedCompilerSha256, 64);
  const get = async path => {
    const response = await fetchImpl(origin + path, {
      method: 'GET', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(15000)
    });
    if (!response || response.redirected === true || !Number.isInteger(response.status))
      throw new Error('NOT_CERTIFIED: invalid/redirected response: ' + path);
    return response;
  };
  // Probe forbidden paths even if the manifest/asset check fails. A missing
  // release manifest must never mask an independently exposed source path.
  const failures = [];
  let manifestBytes;
  if (!approvedDigestPresent) {
    failures.push('NOT_CERTIFIED: independently approved compiler SHA-256 is required');
  } else {
  try {
  const manifestResponse = await get('/release-manifest.json');
  if (manifestResponse.status !== 200 || mime(manifestResponse) !== 'application/json')
    throw new Error('NOT_CERTIFIED: missing or wrongly typed release manifest');
  manifestBytes = await boundedBody(manifestResponse, 256 * 1024, '/release-manifest.json');
  if (manifestBytes.length < 10 || manifestBytes.length > 256 * 1024)
    throw new Error('NOT_CERTIFIED: invalid manifest size');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (!manifest || manifest.schema !== 1 ||
      manifest.source_commit !== expectedCommit ||
      manifest.compiler_sha256 !== approvedCompilerSha256 ||
      !manifest.assets || typeof manifest.assets !== 'object' || Array.isArray(manifest.assets))
    throw new Error('NOT_CERTIFIED: incorrect/unsigned release claims');
  const assetNames = [...ASSETS.map(name => 'play/' + name), ...PUBLICATION_ASSETS].sort();
  if (JSON.stringify(Object.keys(manifest.assets).sort()) !== JSON.stringify(assetNames))
    throw new Error('NOT_CERTIFIED: missing or unexpected released files');
  for (const name of assetNames) {
    const entry = manifest.assets[name];
    if (!entry || !Number.isSafeInteger(entry.size) ||
        entry.size < 1 || entry.size > maxAssetBytes(name) || !hex(entry.sha256, 64))
      throw new Error('NOT_CERTIFIED: invalid manifest entry ' + name);
    const response = await get('/' + name);
    if (response.status !== 200) throw new Error('NOT_CERTIFIED: missing released asset ' + name);
    if (name.endsWith('.wasm') && mime(response) !== 'application/wasm')
      throw new Error('NOT_CERTIFIED: Wasm MIME mismatch ' + name);
    if (name.endsWith('.js') && !JS_MIME.has(mime(response)))
      throw new Error('NOT_CERTIFIED: module JS MIME mismatch ' + name);
    if (name.endsWith('.css') && mime(response) !== 'text/css')
      throw new Error('NOT_CERTIFIED: CSS MIME mismatch ' + name);
    if (name.endsWith('.json') && mime(response) !== 'application/json')
      throw new Error('NOT_CERTIFIED: JSON MIME mismatch ' + name);
    if (name.endsWith('.html') && mime(response) !== 'text/html')
      throw new Error('NOT_CERTIFIED: HTML MIME mismatch ' + name);
    if (name.endsWith('.svg') && mime(response) !== 'image/svg+xml')
      throw new Error('NOT_CERTIFIED: SVG MIME mismatch ' + name);
    if (name.endsWith('.png') && mime(response) !== 'image/png')
      throw new Error('NOT_CERTIFIED: PNG MIME mismatch ' + name);
    const bytes = await boundedBody(response, entry.size, '/' + name);
    if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256)
      throw new Error('NOT_CERTIFIED: deployed asset digest mismatch ' + name);
    if (name === 'play/public/atto_compiler.wasm' &&
        sha256(bytes) !== approvedCompilerSha256)
      throw new Error('NOT_CERTIFIED: unapproved deployed compiler');
    if (name === 'play/index.html') {
      const html = bytes.toString('utf8');
      if (!/http-equiv=["']Content-Security-Policy["']/i.test(html) ||
          !html.includes("default-src 'none'") ||
          !html.includes("connect-src 'self'") ||
          !html.includes("'wasm-unsafe-eval'") ||
          html.includes("'unsafe-inline'"))
        throw new Error('NOT_CERTIFIED: missing or permissive playground CSP');
    }
  }
  // The route users visit must match the reviewed index bytes, not merely
  // have a separately accessible index.html file from a newer release.
  // Verify the user-facing marketing, docs and executable-showcase routes,
  // not just static file URLs; a 200 on /index.html does not prove / is live.
  for (const [routePath, name] of [...PUBLICATION_ASSETS.filter(name => name === 'index.html' || name.endsWith('/index.html')).map(name => ['/' + name.slice(0,-'index.html'.length),name]),['/play/showcase/','play/showcase/index.html']]) {
    const response = await get(routePath);
    if (response.status !== 200 || mime(response) !== 'text/html')
      throw new Error('NOT_CERTIFIED: route missing or not HTML: ' + routePath);
    const entry = manifest.assets[name];
    const bytes = await boundedBody(response,entry.size,routePath);
    if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256)
      throw new Error('NOT_CERTIFIED: route differs from reviewed page: ' + routePath);
  }
  // The project pathname and custom-editor query are distinct entry points.
  // Verify both canonical bodies and both user-facing slashless aliases.
  const createRoutes = [
    ['/play/create/', 'play/create/index.html'],
    ['/play/?create', 'play/index.html'],
    ['/play/?create=', 'play/index.html']
  ];
  for (const [routePath, name] of createRoutes) {
    const response = await get(routePath);
    const entry = manifest.assets[name];
    if (response.status !== 200 || mime(response) !== 'text/html')
      throw new Error('NOT_CERTIFIED: create route unavailable: ' + routePath);
    const bytes = await boundedBody(response, entry.size, routePath);
    if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256)
      throw new Error('NOT_CERTIFIED: create route differs from reviewed page: ' + routePath);
  }
  for (const [alias, name] of [
    ['/play/create', 'play/create/index.html'],
    ['/play?create', 'play/index.html']
  ]) {
    const response = await fetchImpl(origin + alias, {
      method: 'GET', redirect: 'manual', cache: 'no-store',
      signal: AbortSignal.timeout(15000)
    });
    if (!response) throw new Error('NOT_CERTIFIED: missing create alias response: ' + alias);
    const admission = classifyCreateAlias(alias, origin, response.status,
      response.redirected, response.headers?.get?.('location'), mime(response));
    if (admission === 'redirect') {
      await response.body?.cancel?.().catch(() => {});
    } else if (admission === 'html') {
      const entry = manifest.assets[name];
      const bytes = await boundedBody(response, entry.size, alias);
      if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256)
        throw new Error('NOT_CERTIFIED: create alias differs from reviewed page: ' + alias);
    } else {
      throw new Error('NOT_CERTIFIED: create alias unavailable or wrong MIME: ' + alias);
    }
  }
  // The shared /deck URL is often used without a trailing slash. Do not
  // follow redirects: a same-origin, canonical /deck/ redirect is safe, while
  // cross-origin or surprising routes fail publication certification.
  const deckAlias = await fetchImpl(origin + '/deck', {
    method: 'GET', redirect: 'manual', cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  if (!deckAlias || deckAlias.redirected === true ||
      !Number.isInteger(deckAlias.status))
    throw new Error('NOT_CERTIFIED: invalid /deck alias response');
  if ([301, 302, 307, 308].includes(deckAlias.status)) {
    const location = deckAlias.headers?.get?.('location');
    if (location !== '/deck/' && location !== origin + '/deck/')
      throw new Error('NOT_CERTIFIED: /deck redirects outside canonical route');
  } else if (deckAlias.status === 200 && mime(deckAlias) === 'text/html') {
    const entry = manifest.assets['deck/index.html'];
    const bytes = await boundedBody(deckAlias, entry.size, '/deck');
    if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256)
      throw new Error('NOT_CERTIFIED: /deck alias differs from reviewed deck');
  } else {
    throw new Error('NOT_CERTIFIED: /deck route unavailable or wrong MIME (HTTP ' +
      deckAlias.status + ')');
  }
  await deckAlias.body?.cancel?.().catch(() => {});

  const route = await get('/play/');
  if (route.status !== 200 || mime(route) !== 'text/html')
    throw new Error('NOT_CERTIFIED: /play/ route is missing or not HTML');
  const index = manifest.assets['play/index.html'];
  const routeBytes = await boundedBody(route, index.size, '/play/');
  if (routeBytes.length !== index.size || sha256(routeBytes) !== index.sha256)
    throw new Error('NOT_CERTIFIED: /play/ route differs from reviewed index.html');
  const editor = routeBytes.toString('utf8');
  if (!/id=["']source["']/.test(editor) || !editor.includes('src/app.js'))
    throw new Error('NOT_CERTIFIED: /play/ lacks reviewed source compiler editor');
  } catch (error) {
    failures.push(error.message);
  }
  }
  // Always execute these read-only public exposure probes. No missing digest,
  // invalid release manifest, or unreachable asset can suppress a later leak.
  for (const path of FORBIDDEN) {
    try {
      const response = await get(path);
      if (![404, 410].includes(response.status)) {
        // A 503/429/403 is not proof that private source was disclosed.
        // It is still an inconclusive denial probe and MUST fail certification.
        const exposed = response.status >= 200 && response.status < 300;
        throw new Error('NOT_CERTIFIED: ' +
          (exposed ? 'build/test path exposed ' : 'build/test path probe inconclusive ') +
          path + ' (HTTP ' + response.status + ')');
      }
    } catch (error) {
      failures.push(error.message);
    }
  }
  if (failures.length) throw new Error(failures.join('; '));
  return Object.freeze({
    status: 'LIVE_HTTP_VERIFIED',
    source_commit: expectedCommit,
    compiler_sha256: approvedCompilerSha256,
    manifest_sha256: sha256(manifestBytes),
    checked_assets: ASSETS.length + PUBLICATION_ASSETS.length,
    forbidden_probes: FORBIDDEN.length
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await auditLivePlayground({
      expectedCommit: process.env.EXPECTED_SOURCE_SHA,
      approvedCompilerSha256: process.env.ATTO_PUBLIC_COMPILER_SHA256
    });
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error('NOT_CERTIFIED: ' + error.message);
    process.exitCode = 1;
  }
}

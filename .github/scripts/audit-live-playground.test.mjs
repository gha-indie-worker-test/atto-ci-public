import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { ASSETS, PUBLICATION_ASSETS } from './package-playground.mjs';
import { auditLivePlayground, PUBLIC_ORIGIN, FORBIDDEN } from './audit-live-playground.mjs';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const SHA = 'a'.repeat(40);
const files = new Map(await Promise.all(ASSETS.map(async name =>
  ['/play/' + name, await readFile(new URL('../../play/' + name, import.meta.url))])));
// Publication HTML built from Jekyll is synthesized for unit fixtures, while
// real checked-in CSS, SVGs, and PNGs are loaded by their exact bytes.
for (const name of PUBLICATION_ASSETS) {
  const bytes = name.endsWith('.html') && name !== 'index.html' && name !== 'quiz/index.html' && name !== 'whitepapers/index.html'
    ? Buffer.from('<!doctype html><html><head><title>Jekyll fixture</title></head><body>Reviewed '+name+'</body></html>')
    : await readFile(new URL('../../'+name,import.meta.url));
  files.set('/'+name,bytes);
}
const COMPILER = digest(files.get('/play/public/atto_compiler.wasm'));
const base = {
  schema:1, source_commit:SHA, compiler_sha256:COMPILER,
  assets:Object.fromEntries([...files].map(([name,bytes]) =>
    [name.slice(1),{size:bytes.length,sha256:digest(bytes)}]))
};
const contentType = p => p.endsWith('.wasm') ? 'application/wasm' :
  p.endsWith('.js') ? 'text/javascript' :
  p.endsWith('.html') ? 'text/html; charset=utf-8' :
  p.endsWith('.css') ? 'text/css; charset=utf-8' :
  p.endsWith('.json') ? 'application/json' :
  p.endsWith('.svg') ? 'image/svg+xml' :
  p.endsWith('.png') ? 'image/png' : 'application/octet-stream';
const respond = (body, status=200, type='application/octet-stream') =>
  new Response(body,{status,headers:{'content-type':type}});
function fixture({manifest=structuredClone(base), overrides={}, records=[]}={}) {
  const fetchImpl = async (url,init) => {
    assert.ok(url.startsWith(PUBLIC_ORIGIN+'/'), 'never fetch third-party endpoints');
    assert.equal(init.method,'GET');
    const path=url.slice(PUBLIC_ORIGIN.length);
    assert.equal(init.redirect,['/deck','/play/create','/play?create'].includes(path)?'manual':'error');
    assert.equal(init.cache,'no-store');
    records.push(url);
    if (Object.hasOwn(overrides,path)) {
      const response=overrides[path];
      return typeof response==='function'?response():response;
    }
    if (path==='/release-manifest.json')
      return respond(JSON.stringify(manifest),200,'application/json');
    if (['/play/','/play/?create','/play/?create='].includes(path)) return respond(files.get('/play/index.html'),200,'text/html; charset=utf-8');
    if (path==='/play/create/') return respond(files.get('/play/create/index.html'),200,'text/html; charset=utf-8');
    if (path==='/play/create') return new Response(null,{status:301,headers:{location:'/play/create/'}});
    if (path==='/play?create') return new Response(null,{status:301,headers:{location:'/play/?create'}});
    if (path==='/') return respond(files.get('/index.html'),200,'text/html; charset=utf-8');
    if (path==='/atto-the-pl/') return respond(files.get('/atto-the-pl/index.html'),200,'text/html; charset=utf-8');
    if (path==='/comparisons/') return respond(files.get('/comparisons/index.html'),200,'text/html; charset=utf-8');
    if (path==='/quiz/') return respond(files.get('/quiz/index.html'),200,'text/html; charset=utf-8');
    if (path==='/survey/') return respond(files.get('/survey/index.html'),200,'text/html; charset=utf-8');
    if (path==='/deck/') return respond(files.get('/deck/index.html'),200,'text/html; charset=utf-8');
    if (path==='/deck') return new Response(null,{status:301,headers:{location:'/deck/'}});
    if (path==='/whitepapers/') return respond(files.get('/whitepapers/index.html'),200,'text/html; charset=utf-8');
    if (path==='/play/showcase/') return respond(files.get('/play/showcase/index.html'),200,'text/html; charset=utf-8');
    if (path.endsWith('/') && files.has(path+'index.html')) return respond(files.get(path+'index.html'),200,'text/html; charset=utf-8');
    if (files.has(path))
      return respond(files.get(path),200,contentType(path));
    if (FORBIDDEN.includes(path)) return respond('not found',404,'text/plain');
    throw new Error('unexpected path '+path);
  };
  return {fetchImpl, expectedCommit:SHA, approvedCompilerSha256:COMPILER};
}
const shouldFail = async (opts,pattern=/NOT_CERTIFIED/) =>
  assert.rejects(auditLivePlayground(opts),pattern);

test('actual approved tree passes exact manifest, Wasm MIME, CSP and forbidden path probes',async()=>{
  const records=[];
  const receipt=await auditLivePlayground(fixture({records}));
  assert.equal(receipt.status,'LIVE_HTTP_VERIFIED');
  assert.equal(receipt.checked_assets,ASSETS.length + PUBLICATION_ASSETS.length);
  assert.equal(receipt.forbidden_probes,FORBIDDEN.length);
  assert.equal(receipt.compiler_sha256,COMPILER);
  assert.equal(records.length,9+PUBLICATION_ASSETS.filter(name=>name==='index.html'||name.endsWith('/index.html')).length+ASSETS.length+PUBLICATION_ASSETS.length+FORBIDDEN.length);
  assert.ok(!ASSETS.includes('BUILD_RECEIPT.md'));
  assert.ok(records.includes(PUBLIC_ORIGIN+'/play/BUILD_RECEIPT.md'));
});
test('invalid source identity or alternate origin fails before network',async()=>{
  for(const overrides of [
    {expectedCommit:''},
    {expectedCommit:'not-a-SHA'},
    {origin:'https://attacker.example'}
  ]) {
    let called=0;
    await shouldFail({...fixture(),...overrides,
      fetchImpl:async()=>{called++;throw new Error('should not fetch')}});
    assert.equal(called,0,'invalid origin or source identity cannot fetch');
  }
  await shouldFail({...fixture(),expectedCommit:'b'.repeat(40)});
  await shouldFail({...fixture(),approvedCompilerSha256:'b'.repeat(64)});
});

test('missing or malformed compiler approval still checks every public source-leak path',async()=>{
  const leaks={
    '/play/tests/compiler.test.mjs':respond('EXPOSED',200,'text/javascript'),
    '/play/package.json':respond('EXPOSED',200,'application/json')
  };
  for(const approvedCompilerSha256 of [undefined, '', 'x'.repeat(64)]) {
    const records=[];
    const site=fixture({overrides:leaks,records});
    await assert.rejects(
      auditLivePlayground({...site,approvedCompilerSha256}),
      error=> /independently approved compiler SHA-256 is required/.test(error.message) &&
        error.message.includes('build/test path exposed /play/tests/compiler.test.mjs') &&
        error.message.includes('build/test path exposed /play/package.json')
    );
    assert.deepEqual(records.map(u=>u.slice(PUBLIC_ORIGIN.length)),[...FORBIDDEN],
      'missing approval cannot skip, duplicate, or reorder exposure probes');
    assert.ok(!records.includes(PUBLIC_ORIGIN+'/release-manifest.json'),
      'an unapproved manifest is not a release certification attempt');
  }
});

test('no compiler approval cannot hide network errors or later independent leaks',async()=>{
  const records=[];
  const site=fixture({records,overrides:{
    '/play/tests/actor-host.test.mjs':()=>{throw new Error('transient source probe failure')},
    '/play/tests/ui.test.mjs':respond('EXPOSED',200,'text/javascript')
  }});
  await assert.rejects(auditLivePlayground({...site,approvedCompilerSha256:undefined}),
    error=>/independently approved compiler/.test(error.message) &&
      /transient source probe failure/.test(error.message) &&
      error.message.includes('build/test path exposed /play/tests/ui.test.mjs'));
  assert.equal(records.length,FORBIDDEN.length);
});
test('manifest missing, stale, malformed or unallowlisted fails closed',async()=>{
  await shouldFail(fixture({overrides:{
    '/release-manifest.json':respond('not found',404,'text/html')
  }}));
  await shouldFail(fixture({overrides:{
    '/release-manifest.json':respond('{ invalid json content }',200,'application/json')
  }}),/Unexpected end|JSON/);
  await shouldFail(fixture({manifest:{...base,source_commit:'b'.repeat(40)}}));
  await shouldFail(fixture({manifest:{...base,compiler_sha256:'b'.repeat(64)}}));
  const extra=structuredClone(base);extra.assets['play/tests/secret.js']={size:1,sha256:'a'.repeat(64)};
  await shouldFail(fixture({manifest:extra}));
  const missing=structuredClone(base);delete missing.assets['play/index.html'];
  await shouldFail(fixture({manifest:missing}));
});
test('manifest entries cannot hide invalid sizes or hashes',async()=>{
  for(const entry of [
    {size:0,sha256:'a'.repeat(64)},
    {size:1.2,sha256:'a'.repeat(64)},
    {size:1,sha256:'not-sha'},
    null
  ]) {
    const manifest=structuredClone(base);
    manifest.assets['play/index.html']=entry;
    await shouldFail(fixture({manifest}));
  }
});
test('tampered live Wasm, HTML and JS are not certified',async()=>{
  for(const path of ['/play/public/atto_compiler.wasm','/play/index.html','/play/src/app.js']) {
    const overrides={[path]:respond('tampered',200,contentType(path))};
    await shouldFail(fixture({overrides}),/digest mismatch/);
  }
});
test('Wasm, module JavaScript and HTML must have safe MIME',async()=>{
  for(const path of ['/play/public/atto_compiler.wasm','/play/src/app.js','/play/index.html']) {
    const overrides={[path]:respond(files.get(path),200,'text/plain')};
    await shouldFail(fixture({overrides}),/MIME mismatch/);
  }
});
test('CSP cannot silently weaken even when manifest matches new HTML',async()=>{
  const bad=Buffer.from(files.get('/play/index.html').toString('utf8')
    .replace("default-src 'none'","default-src *"));
  const manifest=structuredClone(base);
  manifest.assets['play/index.html']={size:bad.length,sha256:digest(bad)};
  await shouldFail(fixture({manifest,overrides:{
    '/play/index.html':respond(bad,200,'text/html; charset=utf-8')
  }}),/CSP/);
});
test('publicly exposed forbidden files invalidate the deployment',async()=>{
  for (const path of FORBIDDEN) {
    const overrides={[path]:respond('EXPOSED',200,'text/plain')};
    await shouldFail(fixture({overrides}),/build\/test path exposed/);
  }
});
test('wrong status, redirected reads and failed network never certify',async()=>{
  await shouldFail(fixture({overrides:{
    '/play/public/atto_compiler.wasm':respond('unavailable',403,'text/plain')
  }}));
  await shouldFail(fixture({overrides:{
    '/release-manifest.json':{status:200,redirected:true}
  }}));
  await shouldFail({...fixture(),fetchImpl:async()=>{throw new Error('DNS unavailable')}},/DNS unavailable/);
});
test('release workflow postflight is read-only and cannot deploy itself',async()=>{
  const flow=await readFile(new URL('../workflows/live-public-playground-audit.yml',import.meta.url),'utf8');
  assert.match(flow,/schedule:/);
  assert.match(flow,/workflow_run:/);
  assert.match(flow,/workflow_dispatch:/);
  assert.match(flow,/audit-live-playground\.mjs/);
  assert.match(flow,/permissions:\n\s+contents: read/);
  assert.ok(!flow.includes('pages: write') && !flow.includes('id-token: write'));
});

test('all source paths observed in the legacy Pages leak are forbidden', () => {
  const observed = [
    '/play/package.json',
    '/play/tests/browser-e2e.mjs',
    '/play/tests/compiler.test.mjs',
    '/play/tests/ui.test.mjs'
  ];
  for (const path of observed) {
    assert.ok(FORBIDDEN.includes(path), 'unmonitored observed live exposure ' + path);
  }
  const publicAssets = new Set(ASSETS.map(name => '/play/' + name));
  assert.equal(new Set(FORBIDDEN).size, FORBIDDEN.length, 'duplicate negative exposure probe');
  for (const path of FORBIDDEN) {
    assert.ok(!publicAssets.has(path), 'forbidden path incorrectly approved in release: ' + path);
  }
});

test('missing manifest cannot mask multiple simultaneous leaked source files', async () => {
  const overrides = {
    '/release-manifest.json': respond('not found',404,'text/plain'),
    '/play/tests/compiler.test.mjs': respond('EXPOSED',200,'text/javascript'),
    '/play/tests/ui.test.mjs': respond('EXPOSED',200,'text/javascript'),
    '/play/package.json': respond('EXPOSED',200,'application/json')
  };
  const records=[];
  await assert.rejects(auditLivePlayground(fixture({overrides,records})), error =>
    /missing or wrongly typed release manifest/.test(error.message) &&
    /build\/test path exposed \/play\/tests\/compiler\.test\.mjs/.test(error.message) &&
    /build\/test path exposed \/play\/tests\/ui\.test\.mjs/.test(error.message) &&
    /build\/test path exposed \/play\/package\.json/.test(error.message)
  );
  for (const path of FORBIDDEN) {
    assert.ok(records.includes(PUBLIC_ORIGIN + path),
      'negative probes must continue despite missing manifest: ' + path);
  }
});

test('network failures cannot prevent checking later independent disclosure probes', async () => {
  const site = fixture({overrides:{
    '/play/tests/browser-e2e.mjs': () => { throw new Error('probe network failure'); },
    '/play/tests/ui.test.mjs': respond('EXPOSED',200,'text/javascript')
  }});
  await assert.rejects(auditLivePlayground(site), error =>
    /probe network failure/.test(error.message) &&
    /build\/test path exposed \/play\/tests\/ui\.test\.mjs/.test(error.message)
  );
});

test('live denial checks cover every previously observed legacy test leak and remain disjoint',()=>{
  const forbidden = new Set(FORBIDDEN);
  const released = new Set(ASSETS.map(name=>'/play/'+name));
  assert.equal(forbidden.size,FORBIDDEN.length,'denylist cannot contain duplicate probes');
  for(const observed of [
    '/play/tests/browser-e2e.mjs',
    '/play/tests/compiler.test.mjs',
    '/play/tests/ui.test.mjs',
    '/play/package.json',
    '/play/BUILD_RECEIPT.md'
  ]) assert.ok(forbidden.has(observed),'missing live exposure probe '+observed);
  for(const path of FORBIDDEN) assert.ok(!released.has(path),
    'cannot forbid a reviewed release asset: '+path);
});

test('the push-deploy workflow fails if the deployed HTTPS site fails the live check',async()=>{
  const flow=await readFile(new URL('../workflows/approved-playground-pages.yml',import.meta.url),'utf8');
  const deploy=flow.indexOf('      - id: deployment');
  const audit=flow.indexOf('      - name: Live HTTPS check of the deployed site');
  assert.ok(deploy>=0 && audit>deploy,'live check must run after deploy-pages');
  const section=flow.slice(audit);
  assert.ok(section.includes('EXPECTED_SOURCE_SHA: ${{ github.sha }}'));
  assert.ok(section.includes('export ATTO_PUBLIC_COMPILER_SHA256="$(jq -r .compiler_sha256 play/public/atto_compiler.receipt.json)"'));
  assert.ok(section.includes('node .github/scripts/audit-live-playground.mjs'));
  assert.ok(section.includes('for attempt in 1 2 3 4 5 6 7 8'));
  assert.match(section,/\n\s+exit 1\s*$/);
  assert.ok(!flow.includes('continue-on-error: true'));
});


test('every source tree test file must be denied in real public HTTPS probes', async () => {
  const testFiles = await readdir(new URL('../../play/tests/', import.meta.url), {withFileTypes:true});
  const forbidden = new Set(FORBIDDEN);
  assert.ok(testFiles.some(e=>e.name==='actor-host.test.mjs'), 'actor source tests must exist');
  for (const file of testFiles) {
    assert.ok(file.isFile(), 'no unreviewed nested test asset or symlink: '+file.name);
    assert.ok(forbidden.has('/play/tests/'+file.name),
      'new internal test file lacks a public denial probe: '+file.name);
  }
  for (const known of ['/play/package.json','/play/package-lock.json',
    '/play/BUILD_RECEIPT.md','/play/scripts/vendor-compiler.sh'])
    assert.ok(forbidden.has(known),'missing internal source denial '+known);
});

test('public /play/ route must match exact reviewed index and MIME', async () => {
  for (const route of [
    respond('missing',404,'text/plain'),
    respond('wrong HTML',200,'text/html'),
    respond(files.get('/play/index.html'),200,'text/html-spoof')
  ]) {
    await shouldFail(fixture({overrides:{'/play/':route}}),/NOT_CERTIFIED/);
  }
});

test('public showcase route must match exact allowlisted gallery bytes and MIME', async () => {
  const path='/play/showcase/';
  const approved=files.get('/play/showcase/index.html');
  assert.ok(approved?.length > 100, 'showcase gallery must exist in the allowlist');
  const stale=Buffer.from(approved);
  stale[0] ^= 1;
  for (const response of [
    respond('missing',404,'text/plain'),
    respond('incorrect response type',200,'text/plain'),
    respond(stale,200,'text/html; charset=utf-8'),
    respond(Buffer.concat([approved,Buffer.from('unapproved trailing bytes')]),200,'text/html')
  ]) {
    const records=[];
    const site=fixture({records,overrides:{[path]:response}});
    await shouldFail(site,/NOT_CERTIFIED/);
    for (const forbidden of FORBIDDEN) assert.ok(
      records.includes(PUBLIC_ORIGIN+forbidden),
      'failed gallery route must not suppress later leak probe '+forbidden);
  }
});

test('MIME essence must reject disguised suffixes and parameter-based type spoofing', async () => {
  await shouldFail(fixture({overrides:{
    '/release-manifest.json':respond(JSON.stringify(base),200,'text/plain; hint=application/json')
  }}),/missing or wrongly typed release manifest/);
  for(const [path,type] of [
    ['/play/public/atto_compiler.wasm','application/wasm-bogus'],
    ['/play/src/app.js','text/plain; hint=javascript'],
    ['/play/styles.css','text/css-extra'],
    ['/play/public/atto_compiler.receipt.json','application/json-extra'],
    ['/play/index.html','text/html-extra']
  ]) {
    await shouldFail(fixture({overrides:{
      [path]:respond(files.get(path),200,type)
    }}),/MIME mismatch/);
  }
});

test('valid parameterized media types remain accepted', async () => {
  const audit = await auditLivePlayground(fixture({overrides:{
    '/release-manifest.json':respond(JSON.stringify(base),200,'Application/JSON; charset=utf-8'),
    '/play/src/app.js':respond(files.get('/play/src/app.js'),200,'Text/Javascript; charset=UTF-8')
  }}));
  assert.equal(audit.status,'LIVE_HTTP_VERIFIED');
});

test('oversized streamed HTTP body cancels early yet still checks leaked paths', async () => {
  const records=[];
  let cancelled=false, pulls=0;
  const stream=new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(new Uint8Array(128*1024));
      if(pulls>=10) controller.close();
    },
    cancel() {cancelled=true;}
  });
  await shouldFail(fixture({records,overrides:{
    '/play/index.html':respond(stream,200,'text/html')
  }}),/oversized response/);
  assert.ok(cancelled,'early byte limit must cancel malicious response stream');
  assert.ok(pulls<10,'oversized stream must not be fully buffered');
  for(const name of FORBIDDEN)
    assert.ok(records.includes(PUBLIC_ORIGIN+name),'negative audit suppressed after malformed asset '+name);
});

test('invalid, oversized, inconsistent HTTP Content-Length and absent body fail closed', async () => {
  const path='/play/index.html',body=files.get(path);
  for(const length of ['-1','01','Infinity',String(body.length+1),'999999999999999999999']) {
    const response=new Response(body,{status:200,headers:{
      'content-type':'text/html','content-length':length
    }});
    await shouldFail(fixture({overrides:{[path]:response}}),
      /(?:invalid\/oversized|inconsistent) Content-Length/);
  }
  await shouldFail(fixture({overrides:{
    '/release-manifest.json':new Response(null,{status:200,headers:{'content-type':'application/json'}})
  }}),/missing readable response body/);
  await shouldFail(fixture({overrides:{
    '/release-manifest.json':respond(Buffer.alloc(256*1024+1),200,'application/json')
  }}),/oversized response/);
});

test('oversized exact /play/ route is rejected without allocating beyond reviewed HTML length', async () => {
  const body=Buffer.concat([files.get('/play/index.html'),Buffer.from('ADDED')]);
  await shouldFail(fixture({overrides:{'/play/':respond(body,200,'text/html')}}),
    /oversized response/);
});


test('compressed HTTPS transfers are checked against decoded approved release bytes', async () => {
  const html = files.get('/play/index.html');
  for (const encoding of ['gzip', 'br', 'deflate']) {
    // Mock the Response Node fetch exposes AFTER transparent decompression:
    // its Content-Length still describes the original compressed wire body.
    const response = (bytes, type) => new Response(bytes, {headers:{
      'content-type':type, 'content-encoding':encoding, 'content-length':'9'
    }});
    const audit = await auditLivePlayground(fixture({overrides:{
      '/release-manifest.json': response(JSON.stringify(base), 'application/json'),
      '/play/public/atto_compiler.wasm': response(files.get('/play/public/atto_compiler.wasm'), 'application/wasm'),
      '/play/': response(html, 'text/html')
    }}));
    assert.equal(audit.status, 'LIVE_HTTP_VERIFIED');
    assert.equal(audit.compiler_sha256, COMPILER);
  }
});

test('compressed responses cannot bypass exact hash, decoded size or encoding checks', async () => {
  const path = '/play/index.html', body = files.get(path);
  const encoded = (data, encoding, length='8') => new Response(data,{headers:{
    'content-type':'text/html', 'content-encoding':encoding, 'content-length':length
  }});
  const tampered = Buffer.from(body);
  tampered[10] ^= 1;
  await shouldFail(fixture({overrides:{[path]:encoded(tampered,'br')}}), /digest mismatch/);
  await shouldFail(fixture({overrides:{[path]:encoded(Buffer.concat([body,Buffer.from('extra')]),'gzip')}}), /oversized response/);
  await shouldFail(fixture({overrides:{[path]:encoded(body,'identity')}}), /inconsistent Content-Length/);
  for (const invalid of ['zstd', 'gzip, br', 'compress']) {
    await shouldFail(fixture({overrides:{[path]:encoded(body,invalid)}}), /unsupported Content-Encoding/);
  }
});


test('unavailable and access-denied source probes fail closed without falsely claiming disclosure', async () => {
  const path='/play/tests/ui.test.mjs';
  for (const status of [403,429,503]) {
    const audit=fixture({overrides:{[path]:respond('not served',status,'text/plain')}});
    await assert.rejects(auditLivePlayground(audit), error => {
      assert.match(error.message, new RegExp('build/test path probe inconclusive .*HTTP ' + status));
      assert.doesNotMatch(error.message, /build\/test path exposed .*ui\.test\.mjs/);
      return true;
    });
  }
  await shouldFail(fixture({overrides:{[path]:respond('LEAKED',200,'text/plain')}}),
    /build\/test path exposed .*ui\.test\.mjs/);
});

test('marketing, paper and PNG assets are included in the live release contract',async()=>{
  const records=[];
  await auditLivePlayground(fixture({records}));
  for(const rel of ['index.html','assets/atto-logo.svg','assets/atto-mark.svg',
    'assets/favicon-32x32.png','assets/apple-touch-icon.png','assets/atto-social-preview.png',
    'whitepapers/index.html']) assert.ok(records.includes(PUBLIC_ORIGIN+'/'+rel),rel);
  for(const route of ['/','/whitepapers/','/play/showcase/'])
    assert.ok(records.includes(PUBLIC_ORIGIN+route),route);
});
test('replaced or missing public brand assets fail live verification',async()=>{
  for(const path of ['/assets/atto-logo.svg','/assets/atto-mark.svg',
    '/assets/atto-social-preview.png','/index.html','/whitepapers/index.html']){
    await shouldFail(fixture({overrides:{[path]:respond('tampered',200,contentType(path))}}),/digest mismatch/);
  }
  const asset='assets/atto-social-preview.png';
  const bad=structuredClone(base); delete bad.assets[asset];
  await shouldFail(fixture({manifest:bad}),/missing or unexpected released files/);
});
test('stale route content and brand MIME cannot pass',async()=>{
  await shouldFail(fixture({overrides:{'/':respond('stale home',200,'text/html')}}),/route differs/);
  await shouldFail(fixture({overrides:{'/whitepapers/':respond('stale papers',200,'text/html')}}),/route differs/);
  await shouldFail(fixture({overrides:{'/assets/atto-social-preview.png':
    respond(files.get('/assets/atto-social-preview.png'),200,'application/octet-stream')}}),/PNG MIME/);
});

test('AttoPL mascot route is checked against the approved HTML bytes',async()=>{
  const records=[];
  const receipt=await auditLivePlayground(fixture({records}));
  assert.equal(receipt.status,'LIVE_HTTP_VERIFIED');
  assert.ok(records.includes(PUBLIC_ORIGIN+'/atto-the-pl/'));
  await shouldFail(fixture({overrides:{
    '/atto-the-pl/':respond('stale mascot page',200,'text/html')
  }}),/route differs from reviewed page/);
});

test('the published deck route must resolve to the exact reviewed HTML',async()=>{
  const approved=files.get('/deck/index.html');
  assert.ok(approved?.length>100,'deck must be approved');
  for(const variant of [
    respond('missing',404,'text/plain'),
    respond('wrong MIME',200,'text/plain'),
    respond('stale deck',200,'text/html')
  ]){
    await shouldFail(fixture({overrides:{'/deck/':variant}}),/NOT_CERTIFIED/);
  }
});

test('public /deck link must resolve to exact HTML or an origin-bound canonical redirect', async () => {
  const html=files.get('/deck/index.html');
  for (const response of [
    new Response(null,{status:301,headers:{location:'/deck/'}}),
    new Response(null,{status:308,headers:{location:PUBLIC_ORIGIN+'/deck/'}}),
    respond(html,200,'text/html')
  ]) {
    const audit=await auditLivePlayground(fixture({overrides:{'/deck':response}}));
    assert.equal(audit.status,'LIVE_HTTP_VERIFIED');
  }
  for (const [response,expected] of [
    [respond('not found',404,'text/plain'),'/deck route unavailable'],
    [respond('wrong bytes',200,'text/html'),'/deck alias differs'],
    [respond(html,200,'text/plain'),'/deck route unavailable'],
    [new Response(null,{status:301,headers:{location:'https://attacker.example/deck/'}}),'/deck redirects outside'],
    [new Response(null,{status:302,headers:{location:'/play/'}}),'/deck redirects outside'],
    [{status:200,redirected:true},'invalid /deck alias response']
  ]) {
    const records=[];
    await shouldFail(fixture({records,overrides:{'/deck':response}}),
      new RegExp(expected));
    for (const name of FORBIDDEN)
      assert.ok(records.includes(PUBLIC_ORIGIN+name),
        'invalid deck alias must not suppress exposure probe '+name);
  }
});

test('comparison directory route must match reviewed HTML bytes and MIME', async () => {
  const path='/comparisons/';
  for (const response of [respond('stale comparator',200,'text/html'),respond('missing',404,'text/plain'),respond(files.get('/comparisons/index.html'),200,'text/plain')]) {
    await shouldFail(fixture({overrides:{[path]:response}}),/NOT_CERTIFIED/);
  }
});

test('both exact create URLs accept distinct reviewed HTML or query-preserving canonical redirects', async () => {
  const project=files.get('/play/create/index.html');
  const custom=files.get('/play/index.html');
  for (const [path,html,targets] of [
    ['/play/create',project,['/play/create/']],
    ['/play?create',custom,['/play/?create','/play/?create=']]
  ]) {
    const responses=[respond(html,200,'text/html'), ...targets.flatMap(target=>[
      new Response(null,{status:301,headers:{location:target}}),
      new Response(null,{status:308,headers:{location:PUBLIC_ORIGIN+target}})
    ])];
    for (const response of responses)
      assert.equal((await auditLivePlayground(fixture({overrides:{[path]:response}}))).status,'LIVE_HTTP_VERIFIED');
  }
});
test('create routes cannot disappear, swap editors, lose the query, or redirect off origin', async () => {
  const project=files.get('/play/create/index.html');
  const custom=files.get('/play/index.html');
  for (const [path,response] of [
    ['/play/create/',respond('not found',404,'text/html')],
    ['/play/?create',respond('not found',404,'text/html')],
    ['/play/?create=',respond('not found',404,'text/html')],
    ['/play/create/',respond(custom,200,'text/html')],
    ['/play/?create',respond(project,200,'text/html')],
    ['/play/create',respond(custom,200,'text/html')],
    ['/play?create',respond(project,200,'text/html')],
    ['/play/create',new Response(null,{status:301,headers:{location:'/play/?create'}})],
    ['/play?create',new Response(null,{status:301,headers:{location:'/play/'}})],
    ['/play?create',new Response(null,{status:301,headers:{location:'/play/create/'}})],
    ['/play?create',new Response(null,{status:302,headers:{location:'https://example.com/play/?create'}})],
    ['/play/create',respond(project,200,'text/plain')]
  ]) {
    const records=[];
    await shouldFail(fixture({records,overrides:{[path]:response}}),/NOT_CERTIFIED/);
    assert.ok(FORBIDDEN.every(p=>records.includes(PUBLIC_ORIGIN+p)));
  }
});

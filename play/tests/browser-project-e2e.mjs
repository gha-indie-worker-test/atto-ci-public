/** Dependency-free real Chromium browser E2E using the DevTools Protocol.
 * No virtual-time acceleration: real Web Workers must finish before deadline.
 */
import { createServer } from 'node:http';
import { mkdir, readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = resolve(process.env.ATTO_STATIC_ROOT || new URL('..', import.meta.url).pathname);
// Publication tests read the exact staged receipt, not an inferred ABI.
const receipt = JSON.parse(await readFile(resolve(root,'public/atto_compiler.receipt.json'),'utf8'));
assert.ok(receipt.project_abi === undefined || receipt.project_abi === 1, 'unrecognized project ABI in release receipt');
const candidatePath = process.env.ATTO_RUST_WASM_COMPILER;
assert.ok(!(candidatePath && process.env.ATTO_STATIC_ROOT), 'candidate injection cannot qualify staged public bytes');
const candidate = candidatePath ? await readFile(candidatePath) : null;
const expectProject = Boolean(candidate) || receipt.project_abi === 1;
const compilerModule = await WebAssembly.compile(candidate ?? await readFile(resolve(root,'public/atto_compiler.wasm')));
const expectLocations = WebAssembly.Module.exports(compilerModule).some(e=>e.name==='project_error_file_v1' && e.kind==='function');
const expectTransitive = expectProject && WebAssembly.Module.exports(compilerModule).some(e=>e.name==='compile_project_transitive_v1' && e.kind==='function');
const expectPackage = WebAssembly.Module.exports(compilerModule).some(e=>e.name==='compile_project_package_v1' && e.kind==='function');
const expectGroupedImports = process.env.ATTO_EXPECT_GROUPED_IMPORTS === '1';
if (expectGroupedImports) assert.ok(expectPackage, 'grouped local imports require the package compiler');
const expectBrowserConstructs = process.env.ATTO_EXPECT_BROWSER_CONSTRUCTS === '1';
// A compiler that links module, namespace, fnc and class imports in one
// package program (atto-source.rs #1923). Older pins must keep the button off.
const expectAllImportKinds = process.env.ATTO_EXPECT_ALL_IMPORT_KINDS === '1';
if (expectAllImportKinds) assert.ok(candidate && expectPackage, 'all import kinds qualification requires the package candidate');
if (expectBrowserConstructs) assert.ok(candidate && expectPackage, 'language construct qualification requires the package candidate');
// Candidate-only qualification does not change admission on the public pin.
const galleryCases = process.env.ATTO_EXPECT_COLLECTION_GALLERY === '1' ? [
  ['immutable-vector-const', 9],
  ['immutable-vector-updates', 139],
  ['immutable-vector-rebinding', 10],
  ['immutable-list', 3],
  ['immutable-map-set', 60],
  ['immutable-collection-pipelines', 14],
  ['dyn-interfaces', 0, 'hello\n']
] : [];
if (process.env.ATTO_EXPECT_GENERIC_DEFAULTS === '1') galleryCases.push(['generic-defaults', 42]);
if (process.env.ATTO_EXPECT_NEGATED_CONDITIONALS === '1') galleryCases.push(['ifnot-unless-guard', 42]);
if (process.env.ATTO_EXPECT_OPTIONAL_STRING === '1') {
  galleryCases.push(['optional-omittable', 0, 'Hello, guest\nHello, stranger\nHello, Atto\n']);
}
if (process.env.ATTO_EXPECT_OWNER_PERMISSIONS === '1') galleryCases.push(['local-mutability', 2]);
const galleryCandidate = galleryCases.length > 0;
if (galleryCandidate) assert.ok(candidate && expectProject, 'gallery checks require a project candidate');
const browserConstructs = [
  ['hex and defaulted generics', 'fnc answer<T=int>(T n): T { return n; } pub fnc main(): int { val n = 0x2a; return answer(n); }'],
  ['string-keyed maps', 'pub fnc main(): int { val map: Map<string,int> = {"answer" => 42}; return map.get("answer").expect("missing"); }'],
  ['mutable class receivers', 'define class Counter as pub let int n = 40; end pub mtd (mut self: Counter) add(): int { self.n = self.n + 2; return self.n; } pub fnc main(): int { let counter = new Counter(); return counter.add(); }'],
  ['qualified task timers', 'pub susp fnc main(): int { await std.time.sleep(1ms); return 42; }'],
  ['persistent integer vectors', 'pub fnc main(): int { const Vector<int> original = [20, 1]; val changed: Vector<int> = original.updated(1, 22); val extended: Vector<int> = changed.appended(original[1]); return original[0] + changed[1] + extended[2] - 1; }'],
  ['typed scalar callback arguments', 'fnc apply(fnc(int)->int transform, int value): int { return transform(value); } pub fnc main(): int { val double = |n| : int -> n * 2; return apply(double, 21); }'],
  ['persistent map upserts', 'pub fnc main(): int { val Map<string,int> original = {"a" => 20}; val changed: Map<string,int> = original.updated("a", 22); val added = changed.updated("b", 2); return original.get_or("a", 0) + changed.get_or("a", 0) + added.get_or("b", 0) - added.len(); }'],
  ['typed division error recovery', 'fnc ratio(int n, int divisor): int { return n / divisor; } pub fnc main(): int { try { return ratio(84, 0); } catch (err) { if err is type DivisionByZeroError { return 42; } else { throw err; } } finally {} }'],
];
const pin = candidate ? "export const COMPILER_SHA256 = '"+createHash('sha256').update(candidate).digest('hex')+"';\nexport const COMPILER_BYTES = "+candidate.length+";\n" : null;
const mime = { '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.md': 'text/plain; charset=utf-8' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!path.startsWith('/play/')) throw new Error('outside playground');
    let rel = path.slice('/play/'.length) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    if (candidate && rel === 'public/atto_compiler.wasm') {
      res.writeHead(200,{'Content-Type':'application/wasm'});res.end(candidate);return;
    }
    if (candidate && rel === 'src/compiler-pin.js') {
      res.writeHead(200,{'Content-Type':'text/javascript'});res.end(pin);return;
    }
    const abs = resolve(root, rel);
    if (abs !== root && !abs.startsWith(root + sep)) {res.writeHead(403);res.end();return;}
    if (!(await stat(abs)).isFile()) throw new Error('Not a file');
    res.writeHead(200, {'Content-Type': mime[extname(abs)] || 'application/octet-stream', 'X-Content-Type-Options':'nosniff'});
    res.end(await readFile(abs));
  } catch {res.writeHead(404);res.end('Not found');}
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const serverPort = server.address().port;
const userDir = await mkdtemp(join(tmpdir(), 'atto-chrome-'));
// Each concurrent qualification must connect only to its own Chrome profile.
const chrome = spawn(process.env.CHROME_BIN || 'chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--disable-background-networking', '--no-first-run', '--no-proxy-server',
  '--remote-debugging-port=0', `--user-data-dir=${userDir}`, 'about:blank'
], {stdio:['ignore','ignore','pipe']});
let chromeLog='';
chrome.stderr.on('data', chunk => {chromeLog=(chromeLog+chunk.toString()).slice(-3000);});
chrome.on('error', err => {chromeLog += String(err);});
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
async function waitForPort(){
  for(let i=0;i<300;i++){
    try {
      const portFile = await readFile(join(userDir,'DevToolsActivePort'),'utf8');
      const debuggerPort = Number(portFile.split('\n')[0]);
      if (!Number.isInteger(debuggerPort) || debuggerPort < 1 || debuggerPort > 65535) throw new Error('Invalid DevTools port');
      const response=await fetch(`http://127.0.0.1:${debuggerPort}/json/list`,{signal:AbortSignal.timeout(900)});
      if(response.ok)return debuggerPort;
    }catch{}
    if(chrome.exitCode!==null)throw new Error(`Chrome exited: ${chromeLog}`);
    await sleep(100);
  }
  throw new Error(`Chrome DevTools endpoint not reachable: ${chromeLog}`);
}

function timeout(promise, ms, label){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`${label} timed out`)),ms);})]).finally(()=>clearTimeout(timer));
}
const playCases = [];
let ws;
try {
  const port=await waitForPort();
  const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page=targets.find(x=>x.type==='page'&&x.webSocketDebuggerUrl);
  if(!page)throw new Error('No debuggable Chrome page');
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await timeout(new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});}),3000,'CDP connection');
  const pending=new Map();let nextId=1;
  ws.addEventListener('message',event=>{
    const msg=JSON.parse(event.data);
    if(msg.id&&pending.has(msg.id)){const {resolve,reject}=pending.get(msg.id);pending.delete(msg.id);msg.error?reject(new Error(msg.error.message)):resolve(msg.result);}
  });
  const send=(method,params={})=>timeout(new Promise((resolve,reject)=>{
    const id=nextId++;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
  }),5000,method);
  await send('Page.enable');await send('Runtime.enable');
  async function js(expression) {
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  }
  async function until(expression,label) {
    for(let i=0;i<160;i++){const value=await js(expression);if(value)return value;await sleep(100);}
    throw new Error(label+' timed out: '+await js("(document.querySelector('#project-status, #summary')?.textContent ?? '')+' '+(document.querySelector('#project-output, #output')?.textContent ?? '')"));
  }
  const editSource = (id, source) => js(`(() => {
    const editor = document.getElementById(${JSON.stringify(id)});
    editor.value = ${JSON.stringify(source)};
    editor.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  await send('Emulation.setDeviceMetricsOverride', {width:1440, height:1000, deviceScaleFactor:1, mobile:false});
  const nav=await send('Page.navigate',{url:`http://127.0.0.1:${serverPort}/play/create/`});
  assert.ok(!nav.errorText);
  await until("document.querySelectorAll('textarea[data-project-file]:enabled:not([readonly])').length===6",'six editable source files');
  await until("document.querySelector('#check-project')?.disabled===false",'project controls initialized');
  async function editorLayout() {
    return js(`(() => {
      const editors = [...document.querySelectorAll('[data-project-file]')];
      const panes = editors.map(editor => {
        const {left, top, bottom} = editor.closest('article').getBoundingClientRect();
        const {width, height} = editor.getBoundingClientRect();
        return {left, top, bottom, width, height};
      });
      return {panes, toolsTop:document.querySelector('.project-tools').getBoundingClientRect().top,
        buildTop:document.querySelector('.project-build').getBoundingClientRect().top,
        documentWidth:document.documentElement.scrollWidth,
        clientWidth:document.documentElement.clientWidth, viewportWidth:window.innerWidth};
    })()`);
  }
  const desktop = await editorLayout();
  const columns = [...new Set(desktop.panes.map(pane => pane.left))];
  const rows = [...new Set(desktop.panes.map(pane => pane.top))];
  assert.equal(columns.length, 2);
  assert.equal(rows.length, 3);
  desktop.panes.forEach((pane, index) => {
    assert.equal(pane.left, columns[index % 2]);
    assert.equal(pane.top, rows[Math.floor(index / 2)]);
    assert.ok(pane.width > 600 && pane.height >= 320, 'desktop source editors have room for code');
  });
  assert.ok(desktop.toolsTop > desktop.panes.at(-1).bottom);
  assert.ok(desktop.buildTop < desktop.panes[0].top);
  await js('window.scrollTo(0, 600)');
  const scrolled = await editorLayout();
  assert.ok(scrolled.buildTop >= 0 && scrolled.buildTop < 24);
  await js('window.scrollTo(0, 0)');
  await send('Emulation.setDeviceMetricsOverride', {width:390, height:800, deviceScaleFactor:1, mobile:false});
  const narrow = await editorLayout();
  assert.equal(new Set(narrow.panes.map(pane => pane.left)).size, 1);
  assert.equal(new Set(narrow.panes.map(pane => pane.top)).size, 6);
  assert.equal(narrow.viewportWidth, 390);
  assert.equal(narrow.documentWidth, narrow.clientWidth, 'no horizontal document overflow');
  assert.ok(narrow.clientWidth > 350 && narrow.clientWidth <= narrow.viewportWidth);
  await send('Emulation.clearDeviceMetricsOverride');
  console.log('PASS: six editors form two columns and three rows, then stack on narrow screens');
  assert.equal(await js("document.querySelectorAll('.project-files .tok-keyword').length > 6"),true);
  assert.equal(await js("document.querySelector('#package-manifest').previousElementSibling.querySelector('.tok-type').textContent"),'[package]');
  const exportProject = () => js(`(async () => {
    const create = URL.createObjectURL;
    const click = HTMLAnchorElement.prototype.click;
    const revoke = URL.revokeObjectURL;
    let blob;
    try {
      HTMLAnchorElement.prototype.click = () => {};
      URL.createObjectURL = value => { blob = value; return 'blob:test'; };
      URL.revokeObjectURL = () => {};
      document.querySelector('#export-project').click();
      return {backup: blob ? JSON.parse(await blob.text()) : null,
        status: document.querySelector('#export-status').textContent};
    } finally {
      URL.createObjectURL = create;
      HTMLAnchorElement.prototype.click = click;
      URL.revokeObjectURL = revoke;
    }
  })()`);
  const manifestText = await js(`(() => {
    const manifest = document.querySelector('#package-manifest');
    manifest.value = manifest.value.replace('0.1.0', '0.2.0') + '\\n# ' + 'x'.repeat(9000);
    manifest.dispatchEvent(new Event('input'));
    return manifest.value;
  })()`);
  const {backup} = await exportProject();
  assert.equal(backup.files.length, 7);
  assert.equal(backup.files.find(file=>file.path==='.atto.pkg.toml').source, manifestText);
  await js("document.querySelector('#package-manifest').value = 'x'.repeat(524289)");
  const rejectedBackup = await exportProject();
  assert.equal(rejectedBackup.backup,null);
  assert.match(rejectedBackup.status,/exceeds 512 KiB/);
  await js("document.querySelector('#package-manifest').value = document.querySelector('#package-manifest').defaultValue");
  const replaceExample = (button, accept) => js(`(() => {
    const confirm = window.confirm;
    let prompted = false;
    try {
      window.confirm = () => { prompted = true; return ${accept}; };
      document.querySelector(${JSON.stringify(button)}).click();
    } finally {
      window.confirm = confirm;
    }
    return prompted;
  })()`);
  assert.equal(await js("document.querySelector('#compile-project').disabled"),true);
  await js("document.querySelector('#check-project').click()");
  await until("['ready','unsupported','error'].includes(document.querySelector('#project-status')?.dataset.state)",'verified capability');
  assert.equal(await js("document.querySelector('#load-transitive').disabled"),!expectTransitive);
  assert.equal(await js("document.querySelector('#project-profile').options[1].disabled"),!expectTransitive);
  assert.equal(await js("document.querySelector('#load-package').disabled"),!expectPackage);
  assert.equal(await js("document.querySelector('#load-module').disabled"),!expectPackage);
  assert.equal(await js("document.querySelector('#load-all-kinds').disabled"),!expectAllImportKinds);
  if (!expectProject) {
    assert.equal(await js("document.querySelector('#project-status').dataset.state"),'unsupported');
    assert.equal(await js("document.querySelector('#run-project').disabled"),true);
    console.log('PASS: pinned compiler without project ABI fails closed');
  } else {
    assert.equal(await js("document.querySelector('#project-status').dataset.state"),'ready');
    await js("document.querySelector('#compile-project').click()");
    await until("['compiled','error'].includes(document.querySelector('#project-status')?.dataset.state)",'compile');
    assert.equal(await js("document.querySelector('#project-status').dataset.state"),'compiled');
    await js("document.querySelector('#run-project').click()");
    await until("['success','error'].includes(document.querySelector('#project-status')?.dataset.state)",'execute');
    assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 42');
    // Keep Create's other starter files in place, just as when pasting a Play example.
    const starter = await js("document.querySelector('#file-0').value");
    const labs = JSON.parse(await readFile(new URL('./lab-cases.json', import.meta.url), 'utf8'));
    const patterns = JSON.parse(await readFile(new URL('../pattern-catalog.json', import.meta.url), 'utf8'));
    const expectedOutput = {};
    for (const entry of patterns.groups.flatMap(group => group.patterns)) {
      labs['patterns/' + entry.id] = entry.expected;
      expectedOutput['patterns/' + entry.id] = entry.stdout;
    }
    const programs = JSON.parse(await readFile(new URL('./program-cases.json', import.meta.url), 'utf8'));
    for (const [name, expected] of Object.entries(programs)) {
      labs[name] = expected.return;
      expectedOutput[name] = expected.stdout;
    }
    const profile = JSON.parse(await readFile(new URL('../example-backend-profile.json', import.meta.url)));
    for (const entry of profile.preview.filter(e => e.expect === 'exec')) {
      labs['preview/' + entry.name] = entry.return;
      expectedOutput['preview/' + entry.name] = entry.stdout;
    }
    if (galleryCandidate) {
      for (const [name, value, stdout = ''] of galleryCases) {
        labs['preview/' + name] = value;
        expectedOutput['preview/' + name] = stdout;
      }
    }
    // Only the deployed digest has the old package-selector limitation.
    const digest = candidate ? createHash('sha256').update(candidate).digest('hex') : receipt.compiler_sha256;
    const denied = new Set(digest === 'eefe7eb262cce5cbc855651e30ff475d84036dbee23b2afe11b104c62019940c'
      ? ['preview/use-using-with', 'preview/with-scoped-deadlines'] : []);
    let executions = 0;
    for (const [name, expected] of Object.entries(labs)) {
      const source = await readFile(resolve(root, 'examples', name + '.atto'), 'utf8');
      // Keep the exact source for Play, including the two inputs whose package
      // selectors only the deployed project compiler must reject.
      playCases.push({name, source, expected, stdout: expectedOutput[name] ?? ''});
      await editSource('file-0', source);
      assert.equal(await js("document.querySelector('#project-output').textContent"), '', name);
      await js("document.querySelector('#run-project').click()");
      await until("['success','error'].includes(document.querySelector('#project-status').dataset.state)", name);
      if (denied.has(name)) {
        assert.equal(await js("document.querySelector('#project-status').dataset.state"), 'error', name);
        assert.match(await js("document.querySelector('#project-output').textContent"), /^E_UNSUPPORTED: explicit package selector/, name);
        continue;
      }
      executions++;
      assert.equal(await js("document.querySelector('#project-output').textContent"), (expectedOutput[name] ?? '') + 'main() → ' + expected, name);
      if (name === 'patterns/abstract-factory') {
        const taller = source.replace('rows_that_fit(Kit.Touch, 160);', 'rows_that_fit(Kit.Touch, 400);');
        assert.notEqual(taller, source);
        await editSource('file-0', taller);
        await js("document.querySelector('#run-project').click()");
        await until("['success','error'].includes(document.querySelector('#project-status').dataset.state)", 'taller touch screen');
        assert.equal(await js("document.querySelector('#project-output').textContent"),
          'compact rows: 6, unused pixels: 16\ntouch rows: 10, unused pixels: 0\nmain() → 16');
      }
    }
    await editSource('file-0', starter);
    assert.equal(playCases.length, Object.keys(labs).length);
    assert.equal(executions, playCases.length - denied.size);
    console.log('PASS: Create executed ' + executions + ' Play examples and checked ' + denied.size + ' expected diagnostics');
    assert.equal(await js(`(() => {
      const files = [...document.querySelectorAll('[data-project-file]')];
      for (const file of files) {
        file.value += '\\n// edited ' + file.dataset.projectFile;
        file.dispatchEvent(new Event('input'));
      }
      const bonus = files[5];
      bonus.value = bonus.value.replace('return 0', 'return 7');
      bonus.dispatchEvent(new Event('input'));
      return files.filter(file => file.value.includes('// edited ' + file.dataset.projectFile)).length;
    })()`),6);
    await js("document.querySelector('#run-project').click()");
    await until("['success','error'].includes(document.querySelector('#project-status')?.dataset.state)",'sixth source edit');
    assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 49');
    await js("(()=>{const f=document.querySelector('#file-5');f.value=f.defaultValue;f.dispatchEvent(new Event('input'));})()");
    await js("(()=>{const f=document.querySelector('[data-project-file=\"fee.atto\"]');f.value=f.value.replace('return 3','return 4');f.dispatchEvent(new Event('input'));})()");
    assert.equal(await js("document.querySelector('#project-output').textContent"),'');
    await js("document.querySelector('#run-project').click()");
    await until("['success','error'].includes(document.querySelector('#project-status')?.dataset.state)",'recompile edited dependency');
    assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 43');
    await js("(()=>{const f=document.querySelector('[data-project-file=\"main.atto\"]');f.value=f.value.replace('math.double','math.twice');f.dispatchEvent(new Event('input'));})()");
    await js("document.querySelector('#run-project').click()");
    await until("document.querySelector('#project-status')?.dataset.state==='error'",'private export rejection');
    assert.match(await js("document.querySelector('#project-output').textContent"),/E_PRIVATE/);
    await js("(()=>{const f=document.querySelector('[data-project-file=\\\"main.atto\\\"]');f.value=f.value.replace('math.twice','math.double').replace('math.atto','missing.atto');f.dispatchEvent(new Event('input'));})()");
    await js("document.querySelector('#run-project').click()");
    await until("document.querySelector('#project-status')?.dataset.state==='error'",'missing file rejection');
    assert.doesNotMatch(await js("document.querySelector('#project-output').textContent"),/main\(\) →/);
    await js("(()=>{const f=document.querySelector('[data-project-file=\\\"main.atto\\\"]');f.value=f.value.replace('missing.atto','math.atto');f.dispatchEvent(new Event('input'));})()");
    await js("document.querySelector('#run-project').click()");
    await until("['success','error'].includes(document.querySelector('#project-status')?.dataset.state)",'recovery after rejection');
    assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 43');
    const originalMath = await js("document.querySelector('#file-1').value");
    await js("(()=>{const f=document.querySelector('#file-1');f.value='pub fnc double(int x): int { return /* 😀 */ @; }';f.dispatchEvent(new Event('input'));})()");
    await js("document.querySelector('#run-project').click()");
    await until("document.querySelector('#project-status')?.dataset.state==='error'",'dependency diagnostic');
    const buttons = await js("Array.from(document.querySelectorAll('#project-diagnostics button'),b=>b.textContent)");
    if (expectLocations) {
      assert.equal(buttons.length,1);
      assert.match(buttons[0],/^math\.atto:1:[1-9][0-9]*$/);
      await js("document.querySelector('#project-diagnostics button').click()");
      assert.equal(await js("document.activeElement.id"),'file-1');
      assert.equal(await js("document.activeElement.selectionStart"),await js("document.activeElement.value.indexOf('@')"));
      assert.equal(await js("document.activeElement.selectionEnd"),await js("document.activeElement.selectionStart"));
    } else assert.deepEqual(buttons,[]);
    await js("(()=>{const f=document.querySelector('#file-1');f.value="+JSON.stringify(originalMath)+";f.dispatchEvent(new Event('input'));})()");
    assert.equal(await js("document.querySelectorAll('#project-diagnostics button').length"),0);
    await js("document.querySelector('#run-project').click()");
    await until("document.querySelector('#project-status')?.dataset.state==='success'",'recover from dependency diagnostic');
    assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 43');
    // A separate exact-candidate qualification opts into the expanded checker
    // profile; do not infer that capability from the older ordinal export.
    if (process.env.ATTO_TEST_TYPED_PROJECT_DIAGNOSTICS === '1') {
      assert.ok(candidate && expectLocations, 'typed diagnostic gate needs isolated candidate');
      const originalMain = await js("document.querySelector('#file-0').value");
      await js("(()=>{const f=document.querySelector('#file-0');f.value=f.value.replace('math.double(20)','math.double(true)');f.dispatchEvent(new Event('input'));})()");
      await js("document.querySelector('#run-project').click()");
      await until("document.querySelector('#project-status')?.dataset.state==='error'",'caller type diagnostic');
      assert.match(await js("document.querySelector('#project-output').textContent"),/E_TYPE/);
      assert.equal(await js("document.querySelectorAll('#project-diagnostics button').length"),1);
      await js("document.querySelector('#project-diagnostics button').click()");
      assert.equal(await js("document.activeElement.id"),'file-0');
      assert.equal(await js("document.activeElement.selectionStart"),await js("document.activeElement.value.indexOf('true')"));
      await js("(()=>{const f=document.querySelector('#file-0');f.value="+JSON.stringify(originalMain)+";f.dispatchEvent(new Event('input'));})()");
      assert.equal(await js("document.querySelectorAll('#project-diagnostics button').length"),0);
      await js("(()=>{const f=document.querySelector('#file-1');f.value='pub fnc double(int x): int { return /* 😀 */ true; }';f.dispatchEvent(new Event('input'));})()");
      await js("document.querySelector('#run-project').click()");
      await until("document.querySelector('#project-status')?.dataset.state==='error'",'callee return type diagnostic');
      assert.match(await js("document.querySelector('#project-output').textContent"),/E_TYPE/);
      assert.equal(await js("document.querySelectorAll('#project-diagnostics button').length"),1);
      await js("document.querySelector('#project-diagnostics button').click()");
      assert.equal(await js("document.activeElement.id"),'file-1');
      assert.equal(await js("document.activeElement.selectionStart"),await js("document.activeElement.value.indexOf('true')"));
      await js("(()=>{const f=document.querySelector('#file-1');f.value="+JSON.stringify(originalMath)+";f.dispatchEvent(new Event('input'));})()");
      assert.equal(await js("document.querySelectorAll('#project-diagnostics button').length"),0);
      await js("document.querySelector('#run-project').click()");
      await until("document.querySelector('#project-status')?.dataset.state==='success'",'recover from typed diagnostics');
      assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 43');
      console.log('PASS: typed caller/callee diagnostics select exact original Unicode-aware offsets and retire stale navigation');
    }
    if (expectTransitive) {
      const projectText = "Array.from(document.querySelectorAll('[data-project-file], #package-manifest'), editor => editor.value)";
      const before = await js(projectText);
      assert.equal(await replaceExample('#load-transitive',false),true);
      assert.deepEqual(await js(projectText),before);
      assert.equal(await js("document.querySelector('#project-profile').value"),'direct');
      assert.equal(await replaceExample('#load-transitive',true),true);
      assert.equal(await js("document.querySelector('#project-profile').value"),'transitive');
      assert.equal(await js("document.querySelector('#project-output').textContent"),'');
      await js("document.querySelector('#run-project').click()");
      await until("['success','error'].includes(document.querySelector('#project-status').dataset.state)",'transitive diamond');
      assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 42');
      await js("(()=>{const e=document.querySelector('#file-3');e.value=e.value.replace('return 1','return 2');e.dispatchEvent(new Event('input'));})()");
      await js("document.querySelector('#run-project').click()");
      await until("['success','error'].includes(document.querySelector('#project-status').dataset.state)",'edit shared dependency');
      assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 44');
      await js("(()=>{const e=document.querySelector('#file-3');e.value=e.value.replace('return 2','return true');e.dispatchEvent(new Event('input'));})()");
      await js("document.querySelector('#run-project').click()");
      await until("document.querySelector('#project-status').dataset.state==='error'",'transitive type diagnostic');
      assert.equal(await js("document.querySelectorAll('#project-diagnostics button').length"),1);
      await js("document.querySelector('#project-diagnostics button').click()");
      assert.equal(await js("document.activeElement.id"),'file-3');
      assert.equal(await js("document.activeElement.selectionStart"),await js("document.activeElement.value.indexOf('true')"));
      await js("(()=>{const e=document.querySelector('#file-3');e.value=e.value.replace('return true','return 2');e.dispatchEvent(new Event('input'));})()");
      assert.equal(await js("document.querySelectorAll('#project-diagnostics button').length"),0);
      await js("document.querySelector('#run-project').click()");
      await until("['success','error'].includes(document.querySelector('#project-status').dataset.state)",'transitive recovery');
      assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 44');
      console.log('PASS: transitive workbench, shared dependency edit, original file diagnostic and recovery');
    }
    if (expectPackage) {
      assert.equal(await replaceExample('#load-package',true),true);
      const runPackage = async () => {
        await js("document.querySelector('#run-project').click()");
        return until("['success','error'].includes(document.querySelector('#project-status').dataset.state) && document.querySelector('#project-output').textContent",'package run');
      };
      assert.equal(await runPackage(),'main() → 42');
      await js(`(() => {
        const manifest = document.querySelector('#package-manifest');
        manifest.value = manifest.value.replace('bonus.atto','missing.atto');
        manifest.dispatchEvent(new Event('input'));
      })()`);
      assert.match(await runPackage(),/E_IMPORT_PATH.*missing\.atto/);
      await js(`(() => {
        const manifest = document.querySelector('#package-manifest');
        manifest.value = manifest.defaultValue;
        manifest.dispatchEvent(new Event('input'));
      })()`);
      assert.equal(await runPackage(),'main() → 42');
      console.log('PASS: Rust Wasm resolves current manifest, rejects missing provider, and recompiles after manifest repair');
      const priorModuleLoad = await js("document.querySelector('#file-0').value");
      assert.equal(await replaceExample('#load-module',false),true);
      assert.equal(await js("document.querySelector('#file-0').value"),priorModuleLoad);
      assert.equal(await replaceExample('#load-module',true),true);
      assert.equal(await js("document.querySelector('#project-profile').value"),'package');
      assert.match(await js("document.querySelector('#file-0').value"),/import module Lib as math/);
      assert.match(await js("document.querySelector('#file-1').value"),/define module Lib/);
      assert.equal(await runPackage(),'main() → 42');
      await js(`(() => {
        const root = document.querySelector('#file-0');
        root.value = root.value.replace('math.twice(21)','math.twice(true)');
        root.dispatchEvent(new Event('input'));
      })()`);
      await runPackage();
      assert.equal(await js("document.querySelector('#project-status').dataset.state"),'error');
      assert.equal(await replaceExample('#load-module',true),true);
      assert.equal(await runPackage(),'main() → 42');
      console.log('PASS: explicit module alias through actual package compiler and recovery');
      if (expectGroupedImports) {
        const importLine = 'import class (A, B), fnc (four, nine) from "./math.atto";';
        const mainBody = 'pub fnc main(): int { let a = new A(); let b = new B(); return a.x + b.y + four() + nine(); }';
        const mainWith = clause => ['use namespace demo;', clause, mainBody].join('\n');
        await editSource('file-1', [
          'use namespace math;',
          'pub define class A as pub int x: 10; end',
          'pub define class B as pub int y: 19; end',
          'pub fnc four(): int { return 4; }',
          'pub fnc nine(): int { return 9; }',
          'fnc hidden(): int { return 99; }',
        ].join('\n'));
        await editSource('file-0', mainWith(importLine));
        const highlighted = await js(`Array.from(document.querySelector('#file-0').previousElementSibling
          .querySelectorAll('.tok-keyword'), token => token.textContent)`);
        for (const keyword of ['import', 'class', 'fnc', 'from']) assert.ok(highlighted.includes(keyword), keyword);
        assert.equal(await runPackage(), 'main() → 42');
        await editSource('file-0', mainWith(importLine.replace('), fnc', ') fnc')));
        assert.match(await runPackage(), /E_SYNTAX/);
        await editSource('file-0', mainWith(importLine.replace('four, nine', 'four, nine, hidden')));
        assert.match(await runPackage(), /E_PRIVATE/);
        await editSource('file-0', mainWith(importLine));
        assert.equal(await runPackage(), 'main() → 42');
        console.log('PASS: grouped local class and function imports highlight, execute, and recover after rejected edits');
      }
      if (expectBrowserConstructs) {
        for (const [name, source] of browserConstructs) {
          await editSource('file-0', source);
          assert.equal(await runPackage(), 'main() → 42', name);
        }
        await editSource('file-1', 'use namespace math; pub fnc two(): int { return 2; }');
        await editSource('file-0', [
          'import core.num.{fnc clamp as bound};',
          'import fnc (two) from "./math.atto";',
          'define record Reading as int value; end',
          'pub fnc main(): int { let r = Reading{value: 40}; return bound(r.value + two(), 0, 100); }',
        ].join('\n'));
        assert.equal(await runPackage(), 'main() → 42', 'named record with compiler-owned and local imports');
        await editSource('file-1', [
          'use namespace math;',
          'define pub const int limit = 20;',
          'define const int offset = 2;',
          'pub fnc add(int n): int { return n + offset; }',
        ].join('\n'));
        await editSource('file-0', [
          'import const (limit), fnc (add) from "./math.atto";',
          'pub fnc main(): int { return limit + add(limit); }',
        ].join('\n'));
        assert.equal(await runPackage(), 'main() → 42', 'grouped constant and function imports');
        console.log('PASS: new language constructs execute with the Package manifest profile');
      }
    }
    const groupedSnapshot = "Array.from(document.querySelectorAll('[data-project-file], #package-manifest'), editor => editor.value)";
    const beforeGrouped = await js(groupedSnapshot);
    assert.equal(await replaceExample('#load-grouped', false), true);
    assert.deepEqual(await js(groupedSnapshot), beforeGrouped);
    assert.equal(await replaceExample('#load-grouped', true), true);
    const groupedProfile = await js("document.querySelector('#project-profile').value");
    const afterGrouped = await js(groupedSnapshot);
    assert.match(afterGrouped[0], /fnc \(twice as double, bonus\)/);
    assert.deepEqual(afterGrouped.slice(2, 6), beforeGrouped.slice(2, 6));
    if (groupedProfile === 'package') {
      assert.match(afterGrouped[0], /class \(Point as P\)/);
      assert.match(afterGrouped[6], /name = "playground-demo"/);
    } else {
      assert.equal(groupedProfile, 'direct');
      assert.equal(afterGrouped[6], beforeGrouped[6]);
    }
    await js("document.querySelector('#run-project').click()");
    await until("document.querySelector('#project-status').dataset.state==='success'", 'grouped example');
    assert.equal(await js("document.querySelector('#project-output').textContent"), 'main() → 42');
    console.log(`PASS: grouped import example executes through the ${groupedProfile} compiler profile`);
    console.log('PASS: six edited sources, manifest export, file visibility and missing imports in real Chromium');
  }
  const addProjectFile = (path, source) => js(`(() => {
    const path = ${JSON.stringify(path)};
    const input = document.querySelector('#new-file-path');
    input.value = path;
    document.querySelector('#add-project-file').click();
    const editor = [...document.querySelectorAll('[data-project-file]')]
      .find(node => node.dataset.projectFile === path && node === document.activeElement);
    if (!editor) return false;
    editor.value = ${JSON.stringify(source)};
    editor.dispatchEvent(new Event('input'));
    return editor.previousElementSibling.querySelector('.tok-keyword') !== null;
  })()`);
  const helper = 'use namespace offset;\n// café 😀\npub fnc seven(): int { return 7; }\n';
  assert.equal(await addProjectFile('src/offset.atto',helper),true);
  assert.equal(await addProjectFile('data.atto','pub fnc value(): int { return 1; }'),true);
  assert.equal(await addProjectFile('extra.atto','pub fnc other(): int { return 2; }'),true);
  assert.equal(await addProjectFile('../escape.atto',''),false);
  assert.equal(await addProjectFile('SRC/OFFSET.atto',''),false);
  assert.equal(await addProjectFile('src/offset.atto/nested.atto',''),false);
  assert.equal(await js("document.querySelectorAll('[data-project-file]').length"),9);
  const manifestWithComment = '[package]\nname = "larger-project"\nversion = "0.2.0"\n# saved manifest\n';
  const withImport = 'use namespace demo;\nimport * as offset from "./src/offset.atto";\npub fnc main(): int { return offset.seven(); }\n';
  await js(`(() => {
    const manifest = document.querySelector('#package-manifest');
    manifest.value = ${JSON.stringify(manifestWithComment)};
    manifest.dispatchEvent(new Event('input'));
    const main = document.querySelector('#file-0');
    main.value = ${JSON.stringify(withImport)};
    main.dispatchEvent(new Event('input'));
    const profile = document.querySelector('#project-profile');
    profile.value = 'direct';
    profile.dispatchEvent(new Event('change'));
  })()`);
  if (expectProject) {
    await js("document.querySelector('#run-project').click()");
    await until("document.querySelector('#project-status').dataset.state==='success'",'compile newly added import');
    assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 7');
  }
  const key = 'atto.playground.project.v1';
  assert.equal(await js(`localStorage.getItem('${key}')`),null);
  await js("document.querySelector('#save-project').click()");
  await until("document.querySelector('#project-file-status').textContent==='Saved in this browser.'", 'async local save');
  const saved = await js(`localStorage.getItem('${key}')`);
  assert.equal(JSON.parse(saved).files.length,10);
  assert.equal(await js("document.querySelector('#project-file-status').textContent"),'Saved in this browser.');
  const downloads = join(userDir,'project-downloads');
  await mkdir(downloads);
  await send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  await js("document.querySelector('#download-project').click()");
  let zip;
  for (let attempt = 0; attempt < 100 && !zip; attempt++) {
    zip = await readFile(join(downloads,'atto-project.zip')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!zip) await sleep(100);
  }
  assert.ok(zip,'ZIP download did not complete');
  const entries = [];
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const fileLength = zip.readUInt32LE(offset + 18);
    const pathLength = zip.readUInt16LE(offset + 26);
    const pathStart = offset + 30;
    const sourceStart = pathStart + pathLength + zip.readUInt16LE(offset + 28);
    entries.push({path:zip.toString('utf8',pathStart,pathStart+pathLength),
      source:zip.toString('utf8',sourceStart,sourceStart+fileLength)});
    offset = sourceStart + fileLength;
  }
  assert.deepEqual(entries,JSON.parse(saved).files);
  assert.equal(zip.readUInt32LE(offset),0x02014b50);
  assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
  assert.equal(zip.readUInt16LE(zip.length-12),10);
  await js("document.querySelector('#file-0').value = 'unsaved edit';");
  await send('Page.reload');
  await until("document.querySelectorAll('[data-project-file]').length===9 && document.querySelector('#project-file-status').textContent.includes('Restored')",'local project restore');
  assert.equal(await js("document.querySelector('#file-0').value"),withImport);
  assert.equal(await js("document.querySelector('#package-manifest').value"),manifestWithComment);
  assert.equal(await js("document.querySelector('#file-6').value"),helper);
  assert.equal(await js("document.querySelector('#file-6').previousElementSibling.querySelector('.tok-comment').textContent"),'// café 😀');
  assert.equal(await js("document.querySelector('#project-status').dataset.state"),'unchecked');
  // Rename, move and delete: imports that target the file are rewritten.
  const renameTo = (from, to) => js(`(() => {
    const editor = [...document.querySelectorAll('[data-project-file]')].find(e => e.dataset.projectFile === ${JSON.stringify(from)});
    const panel = editor.closest('article');
    panel.querySelector('.file-path').value = ${JSON.stringify(to)};
    panel.querySelector('.rename-file').click();
    return document.querySelector('#project-file-status').textContent;
  })()`);
  const paths = () => js("[...document.querySelectorAll('[data-project-file]')].map(e => e.dataset.projectFile)");
  const runSeven = async label => {
    if (!expectProject) return;
    if (await js("document.querySelector('#run-project').disabled")) {
      await js("document.querySelector('#check-project').click()");
      await until("document.querySelector('#project-status').dataset.state==='ready'", label + ' (capability)');
      await js("(() => { const p = document.querySelector('#project-profile'); p.value = 'direct'; p.dispatchEvent(new Event('change')); })()");
    }
    await js("document.querySelector('#run-project').click()");
    await until("['success','error'].includes(document.querySelector('#project-status').dataset.state)", label);
    assert.equal(await js("document.querySelector('#project-output').textContent"),'main() → 7', label);
  };
  assert.match(await renameTo('src/offset.atto','lib/util/offset.atto'),/updated imports in 1 file/);
  assert.match(await js("document.querySelector('#file-0').value"),/from "\.\/lib\/util\/offset\.atto"/);
  assert.equal(await js("document.querySelector('#file-6').dataset.projectFile"),'lib/util/offset.atto');
  assert.equal(await js("document.querySelector('label[for=\"file-6\"]').textContent"),'lib/util/offset.atto');
  await runSeven('run after renaming an imported file');
  assert.match(await renameTo('main.atto','app/main.atto'),/Renamed main\.atto to app\/main\.atto/);
  assert.match(await js("document.querySelector('#file-0').value"),/from "\.\.\/lib\/util\/offset\.atto"/);
  await runSeven('run after moving the entry file');
  assert.match(await renameTo('data.atto','EXTRA.atto'),/conflicts/);
  assert.match(await renameTo('data.atto','../data.atto'),/project-relative/);
  assert.ok((await paths()).includes('data.atto'));
  assert.equal(await js("document.querySelector('#file-0').closest('article').querySelector('.delete-file').disabled"),true);
  const deleted = await js(`(() => {
    const confirm = window.confirm; let asked = '';
    try {
      window.confirm = text => { asked = text; return true; };
      [...document.querySelectorAll('[data-project-file]')].find(e => e.dataset.projectFile === 'extra.atto')
        .closest('article').querySelector('.delete-file').click();
    } finally { window.confirm = confirm; }
    return asked;
  })()`);
  assert.equal(deleted,'Delete extra.atto?');
  assert.equal((await paths()).length,8);
  assert.ok(!(await paths()).includes('extra.atto'));
  assert.deepEqual(await js("[...document.querySelectorAll('[data-project-file]')].map(e => e.id)"),
    Array.from({length: 8}, (_, i) => 'file-' + i));
  await runSeven('run after deleting a file');
  // Deleting a file that is still imported names its importers.
  const warned = await js(`(() => {
    const confirm = window.confirm; let asked = '';
    try {
      window.confirm = text => { asked = text; return false; };
      document.querySelector('#file-6').closest('article').querySelector('.delete-file').click();
    } finally { window.confirm = confirm; }
    return asked;
  })()`);
  assert.equal(await js("document.querySelector('#file-6').dataset.projectFile"),'lib/util/offset.atto');
  assert.match(warned,/Still imported by: app\/main\.atto/);
  assert.equal((await paths()).length,8);
  // The renamed layout survives Save and reload.
  await js("document.querySelector('#save-project').click()");
  await until("document.querySelector('#project-file-status').textContent==='Saved in this browser.'", 'save renamed layout');
  const renamedLayout = await paths();
  await send('Page.reload');
  await until("document.querySelector('#project-file-status').textContent.includes('Restored')",'restore renamed layout');
  assert.deepEqual(await paths(), renamedLayout);
  assert.match(await js("document.querySelector('#file-0').value"),/from "\.\.\/lib\/util\/offset\.atto"/);
  console.log('PASS: rename, move and delete rewrite imports, keep ids ordered, run, and restore');
  for (let index = 8; index < 16; index++) {
    assert.equal(await addProjectFile(`file${index}.atto`,'pub fnc value(): int { return 0; }'),true);
  }
  assert.equal(await js("document.querySelectorAll('[data-project-file]').length"),16);
  assert.equal(await js("document.querySelector('#add-project-file').disabled"),true);
  console.log('PASS: original and new editors highlight, nine files compile, ZIP contains every file, Save restores the draft, and sixteen files fit');
  if (expectAllImportKinds) {
    const runAll = async label => {
      await js("document.querySelector('#run-project').click()");
      await until("['success','error'].includes(document.querySelector('#project-status').dataset.state)", label);
      assert.equal(await js("document.querySelector('#project-status').dataset.state"), 'success',
        label + ': ' + await js("document.querySelector('#project-output').textContent"));
      assert.equal(await js("document.querySelector('#project-output').textContent"), 'main() → 42', label);
    };
    await js("document.querySelector('#check-project').click()");
    await until("document.querySelector('#project-status').dataset.state==='ready'", 'capability before all import kinds');
    assert.equal(await js("document.querySelector('#load-all-kinds').disabled"), false);
    assert.equal(await replaceExample('#load-all-kinds', true), true);
    assert.equal(await js("document.querySelector('#project-profile').value"), 'package');
    assert.deepEqual(await paths(), ['main.atto', 'math.atto', 'lib/lib.atto', 'shapes/point.atto']);
    await runAll('all import kinds example');
    assert.match(await renameTo('lib/lib.atto', 'modules/core/lib.atto'), /updated imports in 1 file/);
    assert.match(await renameTo('shapes/point.atto', 'point.atto'), /updated imports in 1 file/);
    assert.match(await js("document.querySelector('#file-0').value"), /from "\.\/modules\/core\/lib\.atto"[\s\S]*from "\.\/point\.atto"/);
    await runAll('all import kinds after moving providers');
    await js("(() => { const f = document.querySelector('#file-0'); f.value = f.value.replace('import fnc double as twice', 'import fnc add as twice'); f.dispatchEvent(new Event('input')); })()");
    await js("document.querySelector('#run-project').click()");
    await until("document.querySelector('#project-status').dataset.state==='error'", 'private fnc selection rejected');
    assert.match(await js("document.querySelector('#project-output').textContent"), /E_PRIVATE/);
    console.log('PASS: module, namespace, fnc and class imports run in one program, before and after moving providers');
  }
  if (expectBrowserConstructs || playCases.length) {
    const nav = await send('Page.navigate', {url: `http://127.0.0.1:${serverPort}/play/`});
    assert.ok(!nav.errorText, nav.errorText);
    await until("document.querySelector('#status')?.textContent === 'Ready' && document.querySelector('#source')?.value.length > 0", 'single-file playground');
    if (playCases.length) {
      for (const {name, source, expected, stdout} of playCases) {
        await editSource('source', source);
        await js("document.querySelector('#run').click()");
        await until("['success','error'].includes(document.querySelector('#summary')?.dataset.kind) && !document.querySelector('#run').disabled", name);
        assert.equal(await js("document.querySelector('#summary').dataset.kind"), 'success', name);
        const output = await js("document.querySelector('#output').textContent");
        const footer = /\n\nCompiled [1-9]\d* bytes of Wasm · \d+ ms(?: · \d+ actors? in one tenant worker)?(?: · OresVM (?:carrier thread|event-loop driver \(page not cross-origin isolated\)))?$/;
        assert.match(output, footer, name);
        assert.equal(output.replace(footer, ''), stdout + 'main() → ' + expected, name);
      }
      console.log('PASS: Play executed ' + playCases.length + ' catalog examples with exact output');
    }
    for (const [name, source] of expectBrowserConstructs ? browserConstructs : []) {
      await editSource('source', source);
      await js("document.querySelector('#run').click()");
      await until("['success','error'].includes(document.querySelector('#summary')?.dataset.kind) && document.querySelector('#run')?.disabled === false", name);
      assert.equal(await js("document.querySelector('#summary').dataset.kind"), 'success', name);
      assert.match(await js("document.querySelector('#output').textContent"), /main\(\) → 42/, name);
    }
    if (expectBrowserConstructs) console.log('PASS: new language constructs execute in the single-file playground');
  }
} finally {
  try{ws?.close();}catch{}
  // Chrome helpers can inherit stderr and keep Node alive after the browser exits.
  chrome.stderr.destroy();
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const closed = new Promise(resolve => chrome.once('close', resolve));
    chrome.kill('SIGKILL');
    await timeout(closed, 2500, 'Chrome shutdown').catch(() => {});
  }
  server.close();
  await rm(userDir,{recursive:true,force:true,maxRetries:12,retryDelay:150});
}

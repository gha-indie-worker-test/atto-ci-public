import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const home = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const profile = JSON.parse(await readFile(new URL('../example-backend-profile.json', import.meta.url), 'utf8'));
const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const picker = await readFile(new URL('../src/program-picker.js', import.meta.url), 'utf8');

test('homepage showcases every and only guest-verified language program', () => {
  const verified = profile.preview.filter(row => row.expect === 'exec').map(row => row.name).sort();
  const linked = [...home.matchAll(/href="\.\/play\/\?example=preview\/([a-z-]+)&amp;run=1"/g)]
    .map(match => match[1]).sort();
  assert.equal(verified.length, 50, 'public showcase count must match executable oracle');
  assert.deepEqual(linked, verified, 'showcase must not advertise syntax-only programs for execution');
  assert.match(home, /id="showcase"/);
  assert.match(home, /href="#showcase">Runnable showcase/);
  assert.match(home, /50 real AttoLang programs you can run/);
});

test('deep-link bootstrap restricts source and autorun to the verified manifest', () => {
  assert.match(app, /EXECUTABLE_PREVIEWS\.has\(linkedExample\)/);
  assert.match(app, /shared === null && verifiedExample && entryParams\.get\('run'\) === '1'/);
  assert.match(app, /selector\.value === verifiedExample\) run\(\)/);
  assert.match(app, /smoke === '1' && shared === null && !entryParams\.has\('example'\)/);
  assert.match(picker, /async initialize\(sharedCode = null, initialSample = 'hello'\)/);
  assert.match(picker, /await choose\(initialSample\)/);
  assert.match(app, /if \(!EXAMPLES\.includes\(name\)\) throw new Error\('unknown example'\)/);
});

test('homepage and separate gallery list the same exact-source executable Atto programs', async () => {
  const gallery = await readFile(new URL('../showcase/index.html', import.meta.url), 'utf8');
  const homepageLinks = [...home.matchAll(/href="\.\/play\/\?example=preview\/([a-z-]+)&amp;run=1"/g)]
    .map(match => match[1]).sort();
  const galleryLinks = [...gallery.matchAll(/data-example="preview\/([a-z-]+)"/g)]
    .map(match => match[1]).sort();
  assert.deepEqual(homepageLinks, galleryLinks, 'the two public showcase surfaces must not disagree');
  assert.match(home, /href="\.\/play\/showcase\/"/, 'homepage must link to the full gallery');
  assert.equal(galleryLinks.length, 50, 'every showcase entry must be guest-verified');
});

// Execute the checked-in implementation, not a copied decoder. This is a
// host-level contract check; actual DOM/Worker behavior remains in browser-e2e.
function shareImplementation() {
  const start = app.indexOf('// Share admission is byte-based');
  const end = app.indexOf('function download() {',start);
  assert.ok(start >= 0 && end > start,'share implementation anchors');
  const location = {href:'https://atto-lang.github.io/play/?smoke=1',hash:''};
  const editor = {value:''}, status = {textContent:''};
  const messages = [], copied = [];
  const context = {location,editor,status,TextEncoder,TextDecoder,Uint8Array,URL,atob,btoa,
    display:message=>messages.push(message),
    history:{state:null,replaceState(_state,_title,url){location.href=url.href;location.hash=url.hash;}},
    navigator:{clipboard:{async writeText(url){copied.push(url);}}}};
  const impl = runInNewContext(app.slice(start,end)+'\n({fromHash,share})',context);
  return {context,location,editor,status,messages,copied,...impl};
}

test('share decoder matches the canonical byte and UTF-8 reference for every short input', () => {
  const h=shareImplementation(), alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let checks=0;
  for(let n=0;n<65792;n++){
    const bytes=n<256?Buffer.from([n]):Buffer.from([(n-256)>>8,(n-256)&255]);
    const slug=bytes.toString('base64url');
    let expected=null;
    try { expected=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes); } catch {}
    h.location.hash='#code='+slug;
    assert.equal(h.fromHash(),expected,'canonical input '+slug);
    checks++;
    // Set an unused trailing bit; decoding to the same bytes does not make
    // this a canonical representation. Both one- and two-byte forms have it.
    const last=alphabet.indexOf(slug.at(-1));
    h.location.hash='#code='+slug.slice(0,-1)+alphabet[last|1];
    assert.equal(h.fromHash(),null,'noncanonical input '+slug);
    checks++;
  }
  assert.equal(checks,131584);
});

test('share bounds, Unicode and clipboard fallback preserve source and strip execution flags', async () => {
  const h=shareImplementation();
  for(const source of ['', 'abc', '\uFEFF', '漢字', '🚀', 'x'.repeat(4096),
    '🚀'.repeat(1024), '\uFEFF'+'a'.repeat(4093)]){
    h.location.hash='#code='+Buffer.from(source).toString('base64url');
    assert.equal(h.fromHash(),source);
  }
  for(const slug of ['%', 'Zh', '_w', 'a', 'YWJj=', 'a b',
    Buffer.alloc(4097,97).toString('base64url'),Buffer.from('🚀'.repeat(1025)).toString('base64url')]){
    h.location.hash='#code='+slug;
    assert.equal(h.fromHash(),null);
  }
  for(const source of ['x'.repeat(4097),'🚀'.repeat(1025),'\ud800']){
    h.editor.value=source;
    const before=h.location.href, messageCount=h.messages.length;
    await h.share();
    assert.equal(h.location.href,before);
    assert.equal(h.messages.length,messageCount+1);
    assert.equal(h.copied.length,0);
  }
  h.editor.value='\uFEFF🚀';
  await h.share();
  assert.equal(new URL(h.location.href).search,'');
  assert.equal(h.copied.at(-1),h.location.href);
  assert.equal(h.fromHash(),h.editor.value);
  assert.equal(h.status.textContent,'Share link copied');
  h.context.navigator.clipboard.writeText=async()=>{throw Error('denied');};
  h.editor.value='';
  await h.share();
  assert.equal(h.fromHash(),'');
  assert.equal(h.status.textContent,'Copy URL from address bar');
});

test('entry bootstrap fails closed for malformed source or initialization failure', async () => {
  const start=app.indexOf('const entryParams = new URLSearchParams(location.search);');
  assert.ok(start>=0,'bootstrap anchor');
  const source=app.slice(start);
  for(const scenario of [
    {search:'?smoke=1',hash:'#code=%',shared:null,initial:'custom:new'},
    {search:'?example=preview/lambdas&run=1',hash:'#code=_w',shared:null,initial:'custom:new'},
    {search:'?create=1&smoke=error',hash:'',shared:null,initial:'custom:new'},
    {search:'?create&smoke=error',hash:'',shared:null,initial:'custom:new'},
    {search:'?create&example=preview/lambdas&run=1',hash:'',shared:null,initial:'custom:new'},
    {search:'?smoke=1',hash:'#code=',shared:'',initial:'hello'},
    {search:'?smoke=1',hash:'',shared:null,initial:'hello',reject:true}
  ]){
    const calls=[], errors=[], runs=[];
    const context={URLSearchParams, location:scenario, status:{textContent:''},
      EXECUTABLE_PREVIEWS:new Set(['preview/lambdas']),fromHash:()=>scenario.shared,
      picker:{async initialize(...args){calls.push(args);if(scenario.reject)throw Error('offline');return true;}},
      display:(...args)=>errors.push(args),run:()=>runs.push('run'),
      selector:{value:'preview/lambdas'}, editor:{},loadSample:async()=>{throw Error('unexpected load');}};
    await runInNewContext(source,context);
    assert.equal(calls.length,1);
    assert.equal(calls[0][0],scenario.shared);
    assert.equal(calls[0][1],scenario.initial);
    assert.equal(runs.length,0);
    if(scenario.reject||scenario.hash.startsWith('#code=')&&scenario.shared===null)
      assert.equal(errors.at(-1)?.[1],'error');
  }
});

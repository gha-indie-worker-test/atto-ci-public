import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const read = p => readFileSync(new URL('../../'+p, import.meta.url),'utf8');
const themes = ['atto','vscode','intellij','sublime','zed','emacs','vim'];
test('one parent picker and complete palette coverage on both routes',()=>{
 const css=read('play/editor-themes.css');
 for(const [page,style,scope] of [['play/index.html','play/styles.css','syntax-layer'],['play/create/index.html','play/create/styles.css','project-syntax']]){
  const html=read(page);
  assert.equal((html.match(/data-editor-theme-picker/g)||[]).length,1);
  assert.match(html,/<header[^>]*>[\s\S]*data-editor-theme-picker[\s\S]*<\/header>/);
  for(const theme of themes) assert.ok(html.includes('<option value="'+theme+'">'));
  assert.ok(html.includes('/play/editor-themes.css'));
  assert.ok(html.includes('/play/src/editor-themes.js'));
  for(const [,token] of read(style).matchAll(/\.tok-([\w-]+)/g))
   for(const theme of themes.slice(1)) assert.ok(css.includes('html[data-editor-theme="'+theme+'"] .'+scope+' .tok-'+token));
 }
});
test('shared preference survives invalid and unavailable storage',()=>{
 for(const initial of [null,'vim','bad','__proto__']) for(const blocked of [true,false]){
  const events={},root={dataset:{}},picker={addEventListener:(k,f)=>events[k]=f};
  let saved;
  runInNewContext(read('play/src/editor-themes.js'),{
   document:{querySelector:()=>picker,documentElement:root},
   localStorage:{getItem:()=>{if(blocked)throw Error();return initial},setItem:(k,v)=>{if(blocked)throw Error();saved=v}},
   window:{addEventListener:(k,f)=>events[k]=f}
  });
  assert.equal(root.dataset.editorTheme,!blocked&&initial==='vim'?'vim':'atto');
  for(const v of [...themes,'bad']){
   picker.value=v;events.change();
   assert.equal(root.dataset.editorTheme,v==='bad'?'atto':v);
   assert.equal(picker.value,root.dataset.editorTheme);
   if(!blocked)assert.equal(saved,picker.value);
  }
  events.storage({key:'unrelated',newValue:'zed'});assert.equal(root.dataset.editorTheme,'atto');
  events.storage({key:'atto-playground-editor-theme',newValue:'zed'});assert.equal(root.dataset.editorTheme,'zed');
  events.storage({key:null,newValue:null});assert.equal(root.dataset.editorTheme,'atto');
 }
});

test('release includes both theme assets',()=>{
 const script=read('.github/scripts/package-playground.mjs');
 for(const path of ['editor-themes.css','src/editor-themes.js']) assert.ok(script.includes("'"+path+"'"));
});

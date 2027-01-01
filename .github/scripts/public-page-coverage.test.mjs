import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {PUBLICATION_ASSETS,ASSETS} from './package-playground.mjs';
const root=new URL('../../',import.meta.url);
const allowed=new Set([...PUBLICATION_ASSETS,...ASSETS.map(x=>'play/'+x)]);
// Known non-public source page; publishing it requires a separate review.
const excluded=new Set(['verification/index.html']);
test('every tracked top-level directory landing page has an explicit publication decision',()=>{
 const paths=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0');
 for(const path of paths.filter(x=>/^[a-zA-Z0-9-]+\/index\.html$/.test(x)))
  assert.ok(allowed.has(path)||excluded.has(path),'Missing publication decision: '+path);
});
test('reviewed public HTML local script, stylesheet and image dependencies are allowlisted',async()=>{
 for(const path of PUBLICATION_ASSETS.filter(x=>x.endsWith('.html'))){
  const rendered=process.env.ATTO_RENDERED_SITE_ROOT;
  let html;
  if(rendered){
   html=await readFile(new URL(path,new URL(rendered.replace(/\/$/,'')+'/',root)),'utf8');
  }else{
   try{html=await readFile(new URL(path,root),'utf8');}
   catch(error){
    if(error.code!=='ENOENT')throw error;
    // Jekyll-generated HTML must have a corresponding source; rendered dependencies are checked after build.
    await readFile(new URL(path.replace(/\.html$/,'.md'),root),'utf8');
    continue;
   }
  }
  for(const match of html.matchAll(/<(?:script|img|link)\b[^>]*>/gi)){
   const tag=match[0];
   if(/^<link/i.test(tag)&&! /rel=["']stylesheet["']/i.test(tag))continue;
   const ref=tag.match(/\b(?:src|href)=["']([^"']+)["']/i)?.[1];
   if(!ref||/^(?:https?:|data:|\/\/|#)/i.test(ref))continue;
   const url=new URL(ref,'https://atto-lang.org/'+path);
   assert.ok(allowed.has(decodeURIComponent(url.pathname.slice(1))),path+' missing dependency '+ref);
  }
 }
});

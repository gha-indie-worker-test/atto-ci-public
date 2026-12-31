import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./authority.mjs',import.meta.url),'utf8');
const defects=[
 ['missing-shallow-increment','g.refs++;return id;','return id;',x=>{x.create(0);x.copy(x.token(0),1,false);return x.write(x.token(0),0,9);}],
 ['shared-write-admitted','if(g.refs!==1)return false;','',x=>{x.create(0);x.copy(x.token(0),1,false);return x.write(x.token(0),0,9);}],
 ['stale-release-admitted','this.#roots[t.i]?.g===t.g','this.#roots[t.i]!==null',x=>{x.create(0);const stale=x.token(0);x.drop(stale);x.create(0);return x.drop(stale);}],
 ['deep-copy-alias','if(deep)return this.#new(g.value);','if(deep){g.refs++;return id;}',x=>{x.create(0);x.copy(x.token(0),1,true);return !x.write(x.token(1),0,9);}],
];
const {Authority}=await import('./authority.mjs');
for(const [name,from,to,detect] of defects){assert.equal(source.split(from).length,2);assert.equal(detect(new Authority()),false,name+' baseline');const mutant=source.replace(from,to);const {Authority:M}=await import('data:text/javascript;base64,'+Buffer.from(mutant).toString('base64'));assert.equal(detect(new M()),true,name);console.log('DETECTED '+name);}
console.log('PASS 4/4 mutation controls');

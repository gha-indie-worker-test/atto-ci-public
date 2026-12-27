// Host-only differential gate. Supply local source files from the pinned
// revisions; no checkout, network, credentials, or guest certification.
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const pins = [
  ['java', 'cd131a3526802b13f37cf9fa59bcbc94c09fc1ac'],
  ['js', '3451de9afefa03b983b97f9b46ae7303dfbb806c'],
  ['cpp', 'f15c485e78e5666dd8812cbfd917d166fc368bb6'],
];
function blob(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}
function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function run(command, args, input) {
  const r = spawnSync(command, args, {input, timeout:120000, maxBuffer:8*1024*1024});
  if (r.error) throw r.error;
  assert.equal(r.signal, null, command+' signal');
  assert.equal(r.status, 0, command+' failed: '+r.stderr.toString('utf8'));
  return r.stdout;
}
assert.equal(process.argv.length, 5, 'usage: node runner.mjs JAVA_SOURCE JS_SOURCE CPP_HEADER');
const sources = pins.map(([name, expected], i) => {
  const data = readFileSync(process.argv[i+2]);
  assert.equal(blob(data), expected, name+' source blob mismatch');
  return data;
});
const generator = fileURLToPath(new URL('./generate-callable-effect-spelling-corpus-v1.mjs', import.meta.url));
assert.equal(blob(readFileSync(generator)), '4e31302a8a825f23169df656d6c079c7f43e7c6f', 'generator blob mismatch');
const corpus = run(process.execPath, [generator]);
assert.equal(sha256(corpus), '5ded03f85ed520a7008f021a5ece003238446f047d1407be2823fcdf0cc9e57f');
const lines = corpus.toString('utf8').slice(0,-1).split('\n');
assert.equal(lines.length, 14096);
const cases = lines.map(line => {
  const parts = line.split('\t');
  assert.equal(parts.length, 2);
  assert.match(parts[1], /^(REJECT|0|[1-9][0-9]{0,3})$/);
  assert.ok(parts[1]==='REJECT'||Number(parts[1])<4096);
  return parts;
});
assert.equal(new Set(cases.map(c=>c[0])).size,14070);
assert.equal(cases.filter(c=>c[1]==='REJECT').length,6666);
const input = Buffer.from(cases.map(c=>c[0]+'\n').join(''));
const expected = Buffer.from(cases.map(c=>c[1]+'\n').join(''));
assert.equal(sha256(expected),'c744fa94d9780ad060f7ad6852fb8f6afe98c62078b0361abdc3b4fa3d475cca');
const work = mkdtempSync(join(tmpdir(),'atto-spelling-gate-'));
try {
  const java=join(work,'CallableEffectSpellingV1.java'), js=join(work,'normalizer.mjs'), cpp=join(work,'CallableEffectSpellingV1.hpp');
  writeFileSync(java,sources[0]); writeFileSync(js,sources[1]); writeFileSync(cpp,sources[2]);
  writeFileSync(join(work,'Driver.java'), String.raw`import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static dev.oreslang.compiler.CallableEffectSpellingV1.*;
public class Driver {
  public static void main(String[] args) throws Exception {
    try (var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
      String line;
      while ((line=in.readLine())!=null) {
        var entries=new ArrayList<Spelling>();
        try {
          if (!line.isEmpty()) for (String field:line.split("\\|",-1)) {
            int p=field.indexOf(':');
            if (p<0) throw new IllegalArgumentException("invalid corpus field");
            entries.add(new Spelling(Form.valueOf(field.substring(0,p)),field.substring(p+1)));
          }
          int mask=0; for(var atom:normalize(entries)) mask|=1<<atom.ordinal();
          System.out.println(mask);
        } catch(IllegalArgumentException e) { System.out.println("REJECT"); }
      }
    }
  }
}
`);
  writeFileSync(join(work,'driver.mjs'), String.raw`import {normalizeCallableEffectSpellingV1 as normalize} from './normalizer.mjs';
import {createInterface} from 'node:readline';
const names=['THROWS','RAISES','PANICS','SUSPENDS','BLOCKING','ALLOCATES','LOCKS','SPAWNS','SENDS','RECEIVES','NONDETERMINISTIC','UNSAFE'];
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  try {
    const entries=line?line.split('|').map(s=>({form:s.slice(0,s.indexOf(':')),token:s.slice(s.indexOf(':')+1)})):[];
    let mask=0;
    for(const n of normalize(entries)){const i=names.indexOf(n);if(i<0)throw Error('unknown output atom');mask|=1<<i;}
    console.log(mask);
  } catch(e) {if(!String(e.message).startsWith('E_EFFECT_HEADER:'))throw e;console.log('REJECT');}
}
`);
  writeFileSync(join(work,'driver.cpp'), String.raw`#include "CallableEffectSpellingV1.hpp"
#include <iostream>
#include <string>
#include <vector>
using namespace oreslang::effect_spelling_v1;
int main(){std::string line;while(std::getline(std::cin,line)){
  try{std::vector<Spelling> row;std::string_view s(line);
    while(!s.empty()){auto end=s.find('|');auto field=s.substr(0,end);auto p=field.find(':');
      if(p==std::string_view::npos)throw std::invalid_argument("invalid corpus field");
      auto form=field.substr(0,p);auto kind=form=="PREFIX"?Form::Prefix:form=="TRAILING"?Form::Trailing:form=="ANNOTATION"?Form::Annotation:static_cast<Form>(99);
      row.push_back({kind,field.substr(p+1)});if(end==std::string_view::npos)break;s.remove_prefix(end+1);
    }std::cout<<normalize(row)<<'\n';
  }catch(const std::invalid_argument&){std::cout<<"REJECT\n";}
}}
`);
  const classes=join(work,'classes'); mkdirSync(classes);
  run('javac',['-encoding','UTF-8','-d',classes,java,join(work,'Driver.java')]);
  const executable=join(work,'native-driver');
  run('c++',['-std=c++20','-O2','-Wall','-Wextra','-Wpedantic','-Werror',join(work,'driver.cpp'),'-o',executable]);
  for(const [name,cmd,args] of [['java','java',['-cp',classes,'Driver']],['js',process.execPath,[join(work,'driver.mjs')]],['cpp',executable,[]]]) {
    const output=run(cmd,args,input);
    assert.ok(output.equals(expected),name+' output mismatch; sha256='+sha256(output));
    console.log('HOST_ONLY',name,'rows='+cases.length,'sha256='+sha256(output));
  }
  console.log('HOST_ONLY comparisons='+3*cases.length+' distinct_inputs=14070 negatives_per_implementation=6666');
} finally { rmSync(work,{recursive:true,force:true}); }

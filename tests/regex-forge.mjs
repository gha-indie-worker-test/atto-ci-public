// node tests/regex-forge.mjs PATH_TO_JS PATH_TO_FORGE (Linux x86-64)
// Forge stage zero has arithmetic and four parameter registers. The driver
// selects a row and group. Each emitted leaf takes a one-hot column vector
// and computes the transition or final result. It never sees the oracle.
import {dispatchPrograms} from './regex-dispatch-ir.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const {programs,count}=await dispatchPrograms(process.argv[2]);
const forge=resolve(process.argv[3]);
for(const [file,sha] of Object.entries({
  'compiler/ir.cpp':'9326e3ca28a090a883caedfa2fac8e24ae903733',
  'compiler/ir.hpp':'428e2a39f2f954bdbea11d4dae7d44c229367d53',
  'runtime/BatchedCooperation.hpp':'7cc154b140c82645aa468e5fdb856af6d3f2d4b9',
  'codegen/native.cpp':'eee2ef7ec89ddcb17cc1dd794b0c5507810c3d92',
  'codegen/native.hpp':'8ee418999357cc79d038a547b77840654d9a9640'
})){
  const bytes=readFileSync(join(forge,file));
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),sha,file);
}
const dir=mkdtempSync(join(tmpdir(),'regex-forge-'));
const write=(name,data)=>writeFileSync(join(dir,name),data);
const run=(cmd,args,input)=>execFileSync(cmd,args,{input,cwd:dir,timeout:120000,encoding:'utf8'});
const compile=args=>run('g++',['-std=c++20','-O1','-Wall','-Wextra','-Werror',...args]);
const generator=`#include "codegen/native.hpp"
#include <iostream>
using namespace oresforge;
int main(){
  int id=0;
  while(std::cin>>std::ws&&!std::cin.eof()){
    Program p;
    p.parameter_count=4;
    auto add=[&](Instruction x){p.instructions.push_back(x);return int(p.instructions.size()-1);};
    int sum=add({Op::Constant,0});
    for(int i=0;i<4;i++){
      long value;
      if(!(std::cin>>value))return 1;
      int a=add({Op::Parameter,i}), b=add({Op::Constant,value});
      int term=add({Op::Mul,0,a,b});
      sum=add({Op::Add,0,sum,term});
    }
    add({Op::Return,0,sum});
    auto code=emit_runtime_asm(p,Arch::X86_64);
    for(std::string key:{"oresforge_entry",".Loresforge_overflow"}){
      std::size_t at=0;
      while((at=code.find(key,at))!=std::string::npos){
        at+=key.size();
        code.insert(at,"_"+std::to_string(id));
      }
    }
    std::cout<<code;
    id++;
  }
}`;
const blocks=[],inputs=[];
let driver='';
function table(values){
  const names=[];
  for(let j=0;j<values.length;j+=4){
    names.push('oresforge_entry_'+blocks.length);
    blocks.push(Array.from({length:4},(_,k)=>values[j+k]??0));
  }
  return names.join(',');
}
for(const p of programs){
  const width=p.bounds.length;
  const outputs=p.flags[0].map((_,q)=>p.values[p.flags.findIndex(f=>f[q])]);
  const rows=outputs.map((_,q)=>'{'+table(p.rows.slice(q*width,(q+1)*width))+'}');
  driver+=`{
    Leaf rows[][${Math.ceil(width/4)}]={${rows}};
    Leaf results[]={${table(outputs)}};
    int upper[]={${p.bounds.map(b=>b[1])}};
    for(int i=0;i<${p.cases.length};i++){
      int len,want;
      if(!(std::cin>>len>>want))return 1;
      long state=0;
      for(int j=0;j<len;j++){
        int cp;
        if(!(std::cin>>cp)||cp<0||cp>1114111||(cp>=55296&&cp<=57343))return 2;
        int col=std::lower_bound(upper,upper+${width},cp)-upper;
        state=select4(rows[state],col);
        if(state<0||state>=${outputs.length})return 3;
      }
      if(select4(results,state)!=want)return 4;
      total++;
    }
  }\n`;
  for(const [n,want] of p.cases){
    const points=p.dynamic?Array.from(String(n),c=>c.codePointAt(0)):p.cps;
    inputs.push([points.length,want,...points].join(' '));
  }
}
try{
  write('emit.cpp',generator);
  compile(['-I',forge,'emit.cpp',join(forge,'compiler/ir.cpp'),join(forge,'codegen/native.cpp'),'-o','emit']);
  write('leaves.s',run('./emit',[],blocks.flat().join(' ')+'\n'));
  write('guest.cpp',`#include <algorithm>
#include <iostream>
using Leaf=long(*)(long,long,long,long);
${blocks.map((_,i)=>'extern "C" long oresforge_entry_'+i+'(long,long,long,long);').join('\n')}
long select4(Leaf* f,int k){int j=k%4;return f[k/4](j==0,j==1,j==2,j==3);}
int main(){int total=0;
${driver}
std::cout<<total;}`);
  compile(['guest.cpp','leaves.s','-o','guest']);
  assert.equal(run('./guest',[],inputs.join('\n')+'\n').trim(),String(count));
  console.log('Forge x86-64',blocks.length,'native leaves,',count,'results agree');
}finally{rmSync(dir,{recursive:true,force:true});}

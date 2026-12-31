// node tests/regex-managed.mjs PATH_TO_JS jvm|net
// Compile one closed matcher per guest. Only validated integers enter code.
import {dispatchPrograms} from './regex-dispatch-ir.mjs';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const [root,target]=process.argv.slice(2);
assert(['jvm','net'].includes(target));
const jvm=target==='jvm';
const {programs,count}=await dispatchPrograms(root);
const dir=mkdtempSync(join(tmpdir(),'regex-managed-'));
const write=(name,source)=>writeFileSync(join(dir,name),source);
const run=(cmd,args,input)=>execFileSync(cmd,args,{input,cwd:dir,timeout:90000,encoding:'utf8',
  env:{...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1'}});
const inputs=[];
let methods='',dispatch='';
for(const [i,p] of programs.entries()){
  const result=p.flags[0].map((_,q)=>p.values[p.flags.findIndex(f=>f[q])]);
  for(const [n,want] of p.cases)inputs.push([i,n,want].join(' '));
  methods+=`
    static ${jvm?'final':'readonly'} int[] rows${i} = {${p.rows}};
    static ${jvm?'final':'readonly'} int[] values${i} = {${result}};
    static int f${i}(long n) {
      int q=0;
      int[] points=${!p.dynamic?'new int[]{'+p.cps+'}':jvm?
        'Long.toString(n).codePoints().toArray()':
        'Array.ConvertAll(n.ToString(CultureInfo.InvariantCulture).ToCharArray(), c => (int)c)'};
      ${jvm?'for(int cp : points)':'foreach(int cp in points)'} {
        int col=${p.bounds.slice(0,-1).map(([,hi],j)=>'cp<='+hi+'?'+j+':').join('')}${p.bounds.length-1};
        q=rows${i}[q*${p.bounds.length}+col];
      }
      return values${i}[q];
    }`;
  dispatch+='case '+i+': actual=f'+i+'(n); break;\n';
}
const source=(jvm?'':'using System; using System.Globalization;')+`
class Guest {
  ${methods}
  public static void ${jvm?'main(String[] args)':'Main()'} {
    ${jvm?'var scan=new java.util.Scanner(System.in,java.nio.charset.StandardCharsets.UTF_8).useLocale(java.util.Locale.ROOT);':
      'CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;'}
    for(int i=0;i<${count};i++){
      ${jvm?'int id=scan.nextInt(); long n=scan.nextLong(); int want=scan.nextInt();':
        "string[] parts=Console.ReadLine().Split(' '); int id=int.Parse(parts[0]); long n=long.Parse(parts[1]); int want=int.Parse(parts[2]);"}
      int actual;
      switch(id){${dispatch}default:throw new ${jvm?'AssertionError':'Exception'}();}
      if(actual!=want)throw new ${jvm?'AssertionError':'Exception'}();
    }
    ${jvm?'System.out.println':'Console.WriteLine'}(${count});
  }
}`;
try{
  const stdin=inputs.join('\n')+'\n';
  let out;
  if(jvm){
    write('Guest.java',source);
    run('java',['-m','jdk.compiler/com.sun.tools.javac.Main','-Xlint:all','-Werror','Guest.java']);
    out=run('java',['-cp','.','Guest'],stdin);
  }else{
    write('Guest.cs',source);
    write('NuGet.Config','<configuration><packageSources><clear/></packageSources></configuration>');
    write('Guest.csproj','<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType></PropertyGroup></Project>');
    run('dotnet',['build','-c','Release','--disable-build-servers','-warnaserror']);
    out=run('dotnet',['bin/Release/net10.0/Guest.dll'],stdin);
  }
  assert.equal(out.trim(),String(count));
  console.log(target,count,'compiled results agree');
}finally{rmSync(dir,{recursive:true,force:true});}

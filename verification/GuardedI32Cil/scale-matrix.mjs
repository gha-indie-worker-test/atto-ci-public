import assert from 'node:assert/strict';
import {writeFileSync,mkdtempSync,rmSync,existsSync,readFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const MIN=-2147483648n,MAX=2147483647n;
const source=(lo,hi,expr)=>`pub fnc main(i32 x): i32 { do if x >= ${lo} && x <= ${hi} then return ${expr}; else return 0; fi }`;
const cases=[],denials=[];
for(let k=1n;k<=30n;k++){
    const m=1n<<k,lo=MIN/m,hi=MAX/m;
    for(const expr of [`x * ${m}`,`${m} * x`]){
        const inputs=[...new Set([MIN,MAX,lo-1n,lo,lo+1n,hi-1n,hi,hi+1n,-1n,0n,1n])];
        cases.push({source:source(lo,hi,expr),shift:Number(k),vectors:inputs.map(x=>[x,x>=lo&&x<=hi?x*m:0n])});
        denials.push(source(lo-1n,hi,expr),source(lo,hi+1n,expr));
    }
}
for(const [expr,f] of [['x * 0',x=>0n],['x * 1',x=>x],['x * 3',x=>x*3n],['x * -2',x=>x*(-2n)],['(x + 1) * 2',x=>(x+1n)*2n]]){
    cases.push({source:source(-10n,10n,expr),shift:0,vectors:Array.from({length:23},(_,i)=>{const x=BigInt(i-11);return [x,x>=-10n&&x<=10n?f(x):0n];})});
}
cases.push({source:source(-10n,10n,'(x * 8) + 3'),shift:3,vectors:[-11n,-10n,-1n,0n,1n,10n,11n].map(x=>[x,x>=-10n&&x<=10n?x*8n+3n:0n])});
cases.push({source:'pub fnc main(i32 x): i32 { do if x < -2147483648 then return x * 2; else return 0; fi }',shift:0,vectors:[[MIN,0n],[0n,0n],[MAX,0n]]});
denials.push(source(1073741824n,1073741824n,'(x * 2) - 1'),source(-1073741824n,1073741823n,'(x * 2) + 2'));
const values=cases.reduce((a,c)=>a+c.vectors.length,0);
assert.deepEqual([cases.length,values,denials.length],[67,779,122]);
for(const c of cases)for(const [x,y] of c.vectors){assert.ok(x>=MIN&&x<=MAX);assert.ok(y>=MIN&&y<=MAX);}
if(process.argv[2]==='--manifest-only'){
    console.log(`NET_SCALE_MANIFEST_ONLY sources=${cases.length} values=${values} denials=${denials.length}`);
}else{
    const compiler=resolve(process.argv[2]),host=resolve(process.argv[3]);
    const native=process.argv[4]==='--native';
    const dir=mkdtempSync(join(tmpdir(),'net-i32-scale-'));
    const flags=['--static-checked-i32-cil-v1','--static-checked-i32-scale-cil-v1'];
    const run=(bin,args,timeout=40000)=>{const r=spawnSync(bin,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
    const ok=r=>{assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;};
    let id=0,builds=0,pairs=0,denied=0,nativeBuilds=0,nativeValues=0;
    function emit(c,flag,dll){const file=dll+'.atto';writeFileSync(file,c.source);return run('dotnet',[compiler,flag,file,dll]);}
    function execute(c,flag,shift){const dll=join(dir,'guest-'+(++id)+'.dll');ok(emit(c,flag,dll));assert.ok(existsSync(dll));builds++;const r=run('dotnet',[host,dll,String(shift),...c.vectors.map(v=>String(v[0]))]);assert.equal(r.stderr,'');assert.deepEqual(ok(r).trim().split(/\r?\n/),c.vectors.map(v=>String(v[1])));}
    function aot(c,flag){
        const d=join(dir,'aot-'+(++id));mkdirSync(d);const project=join(d,'Observer.csproj'),dll=join(d,'AttoI32Guest.dll');
        ok(emit(c,flag,dll));
        // Each observer has a separate project directory and a detached native runtime directory.
        const program=join(d,'Program.cs');writeFileSync(program,'using System; using System.Globalization; class Observer { static int Main(string[] args) { foreach(string arg in args) { int x=int.Parse(arg,CultureInfo.InvariantCulture); try { Console.WriteLine(AttoGenerated.Functions.main(x).ToString(CultureInfo.InvariantCulture)); } catch(OverflowException){Console.WriteLine("OVERFLOW");} } return 0; } }');
        writeFileSync(project,`<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><PublishAot>true</PublishAot><InvariantGlobalization>true</InvariantGlobalization><EnableDefaultCompileItems>false</EnableDefaultCompileItems><AssemblyName>Observer</AssemblyName></PropertyGroup><ItemGroup><Compile Include="${program}"/><Reference Include="AttoI32Guest"><HintPath>${dll}</HintPath></Reference></ItemGroup></Project>`);
        const out=join(d,'out');ok(run('dotnet',['publish',project,'-c','Release','-r','linux-x64','--self-contained','true','-o',out],240000));
        const exe=join(out,'Observer'),bytes=readFileSync(exe);assert.equal(bytes.subarray(0,4).toString('hex'),'7f454c46');assert.equal(bytes[4],2);assert.equal(bytes.readUInt16LE(18),62);assert.doesNotMatch(ok(run('ldd',[exe])),/libcoreclr|libhostfxr|libhostpolicy/);
        const standalone=join(d,'standalone');mkdirSync(standalone);const detached=join(standalone,'Observer');copyFileSync(exe,detached);
        const r=run(detached,c.vectors.map(v=>String(v[0])));assert.equal(r.stderr,'');assert.deepEqual(ok(r).trim().split(/\r?\n/),c.vectors.map(v=>String(v[1])));nativeBuilds++;nativeValues+=c.vectors.length;
        console.log('NET_SCALE_NATIVE_ELF',flag,c.shift,createHash('sha256').update(bytes).digest('hex'));
    }
    try{
        if(native){for(const c of [cases[0],cases[28],cases[58],cases[65]])for(const flag of flags)aot(c,flag);assert.deepEqual([nativeBuilds,nativeValues],[8,74]);console.log(`NET_SCALE_NATIVE_AOT_PASS executables=${nativeBuilds} values=${nativeValues}`);}
        else{
            for(const c of cases){execute(c,flags[0],0);execute(c,flags[1],c.shift);pairs+=c.vectors.length;}
            for(const s of denials){const dll=join(dir,'denied-'+(++id)+'.dll');const r=emit({source:s},flags[1],dll);assert.equal(r.status,2);assert.ok(!existsSync(dll));assert.match(r.stderr,/E_CHECKED_I32_UNPROVEN/);denied++;}
            assert.deepEqual([builds,pairs,denied],[134,779,122]);console.log(`NET_SCALE_CIL_PASS builds=${builds} values=${pairs} static_denials=${denied}`);
        }
    }finally{rmSync(dir,{recursive:true,force:true});}
}

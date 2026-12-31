// Source-free Java static wrapper witness, not Atto compiler qualification.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const min=-(1n<<63n), max=(1n<<63n)-1n;
const contexts=[[4n,2n],[2n,1n]];
const inputs=[min,-1n,0n,1n,max];
const fit=x=>x>=min&&x<=max?x:null;
const checked=(alias,x)=>{const [s,b]=contexts[alias];const p=fit(s*x);return p===null?null:fit(p+b);};
const cases=[], expected=[];
for(let n=0;n<=4;n++) for(let code=0;code<10**n;code++){
    let k=code, seq=[], total=0n, calls=0, trapped=false;
    for(let i=0;i<n;i++){const digit=k%10;k=Math.floor(k/10);seq.push([Math.floor(digit/5),inputs[digit%5]]);}
    for(const [alias,x] of seq){calls++;const v=checked(alias,x);if(v===null){trapped=true;break;}const sum=fit(total+v);if(sum===null){trapped=true;break;}total=sum;}
    cases.push([n,...seq.flat()].join(' '));expected.push(trapped?`trap ${calls}`:`${total} ${calls}`);
}
const tmp=mkdtempSync(join(tmpdir(),'atto-named-wrapper-'));
function run(command,args,options={}){const r=spawnSync(command,args,{encoding:'utf8',maxBuffer:4*1024*1024,...options});assert.equal(r.status,0,r.stderr||String(r.error));return r.stdout;}
try {
    const wrappers=contexts.map(([s,b],i)=>`    static long w${i}(long x) { return Math.addExact(Math.multiplyExact(x,${s}L),${b}L); }`).join('\n');
    writeFileSync(join(tmp,'Wrappers.java'),`final class Wrappers {\n${wrappers}\n    static long demo() { return Math.addExact(Math.addExact(w0(10),w1(10)),w0(1)); }\n}\n`);
    writeFileSync(join(tmp,'Driver.java'),`import java.util.Scanner;\nfinal class Driver {\n    public static void main(String[] args) {\n        if(Wrappers.demo()!=69L)throw new AssertionError();\n        Scanner s=new Scanner(System.in);\n        while(s.hasNextInt()){int n=s.nextInt();long total=0;int calls=0;boolean trap=false;\n            for(int i=0;i<n;i++){int alias=s.nextInt();long x=s.nextLong();if(trap)continue;calls++;\n                try {long v=alias==0?Wrappers.w0(x):Wrappers.w1(x);total=Math.addExact(total,v);}\n                catch(ArithmeticException ex){trap=true;}\n            }\n            System.out.println((trap?"trap":Long.toString(total))+" "+calls);\n        }\n    }\n}\n`);
    run('javac',['-Xlint:all','-Werror','-d',tmp,join(tmp,'Wrappers.java'),join(tmp,'Driver.java')]);
    const actual=run('java',['-cp',tmp,'Driver'],{input:cases.join('\n')+'\n'}).trimEnd().split('\n');
    assert.deepEqual(actual,expected);
    const bytecode=run('javap',['-c','-p','-s','-classpath',tmp,'Wrappers']);
    assert.equal((bytecode.match(/descriptor: \(J\)J/g)||[]).length,2);
    assert.equal((bytecode.match(/invokestatic[^\n]*Method w0:\(J\)J/g)||[]).length,2);
    assert.equal((bytecode.match(/invokestatic[^\n]*Method w1:\(J\)J/g)||[]).length,1);
    assert(!/^\s*\d+:\s+(?:new|newarray|anewarray|multianewarray|invokedynamic)\b/m.test(bytecode));
    console.log(`NAMED_WRAPPER_JVM_HOST_ONLY cases=${cases.length} signatures=2 reuse=3 allocation_opcodes=0`);
} finally {rmSync(tmp,{recursive:true,force:true});}

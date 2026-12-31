// Source-free JVM/JS representation witness. Not Atto compiler evidence.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const CAP=8;
const words=['a','b','c'];
const contexts=[11,29];
function each(fn) {
    let n=0;
    for(let len=0;len<=CAP;len++)for(let code=0;code<3**len;code++) {
        let k=code;const args=[];
        for(let i=0;i<len;i++){args.push(words[k%3]);k=Math.floor(k/3);}
        for(const meta of contexts){fn(meta,args);n++;}
    }
    return n;
}
let want,expected,snapshot;
function impl(meta,args){
    if(meta!==expected||args!==want||args.length!==snapshot.length)throw Error('forwarding mismatch');
    for(let i=0;i<args.length;i++)if(args[i]!==snapshot[i])throw Error('element mismatch');
}
// Internal existing-rest carrier ABI; public JS rest syntax is not under test.
function warn(args){impl(11,args);}
function info(args){impl(29,args);}
const js=each((meta,args)=>{want=args;snapshot=args.slice();expected=meta; (meta===11?warn:info)(args);});
want=['a','b'];snapshot=want.slice();expected=11;
assert.throws(()=>impl(11,[...want]),/forwarding mismatch/);
assert.throws(()=>info(want),/forwarding mismatch/);
assert.throws(()=>{want.reverse();warn(want);},/element mismatch/);
const dir=mkdtempSync(join(tmpdir(),'atto-rest-'));
function run(cmd,argv,opts={}){
    const r=spawnSync(cmd,argv,{encoding:'utf8',maxBuffer:4*1024*1024,...opts});
    assert.equal(r.status,0,r.stderr||String(r.error));return r.stdout;
}
try {
    const wrapper=`final class Wrappers {
    static void warn(String... args) { Driver.impl(11,args); }
    static void info(String... args) { Driver.impl(29,args); }
    static void copy(String... args) { Driver.impl(11,args.clone()); }
}`;
    const driver=`final class Driver {
    static String[] want,snapshot; static int expected;
    static void impl(int meta,String[] args) {
        if(meta!=expected||args!=want||args.length!=snapshot.length)throw new IllegalArgumentException("forwarding mismatch");
        for(int i=0;i<args.length;i++)if(args[i]!=snapshot[i])throw new IllegalArgumentException("element mismatch");
    }
    static void reject(Runnable f) { try{f.run();}catch(IllegalArgumentException e){return;}throw new AssertionError("mutation accepted"); }
    public static void main(String[] unused) {
        int count=0;String[] words={new String("a"),new String("b"),new String("c")};
        for(int len=0,pow=1;len<=${CAP};len++,pow*=3)for(int code=0;code<pow;code++){
            String[] args=new String[len];int k=code;
            for(int i=0;i<len;i++){args[i]=words[k%3];k/=3;}
            want=args;snapshot=args.clone();expected=11;Wrappers.warn(args);count++;
            expected=29;Wrappers.info(args);count++;
        }
        want=new String[]{words[0],words[1]};snapshot=want.clone();expected=11;
        reject(()->Wrappers.copy(want));reject(()->Wrappers.info(want));
        reject(()->{String t=want[0];want[0]=want[1];want[1]=t;Wrappers.warn(want);});
        System.out.println(count);
    }
}`;
    writeFileSync(join(dir,'Wrappers.java'),wrapper);writeFileSync(join(dir,'Driver.java'),driver);
    run('javac',['-Xlint:all','-Werror','-d',dir,join(dir,'Wrappers.java'),join(dir,'Driver.java')]);
    const java=Number(run('java',['-cp',dir,'Driver']).trim());assert.equal(java,js);
    const code=run('javap',['-c','-p','-s','-classpath',dir,'Wrappers']);
    for(const name of ['warn','info']){
        const start=code.indexOf('static void '+name+'(');assert(start>=0);
        const end=code.indexOf('\n\n',start);const body=code.slice(start,end<0?code.length:end);
        assert(body.includes('descriptor: ([Ljava/lang/String;)V'));
        assert(/aload_0/.test(body)&&/invokestatic[^\n]*Driver.impl/.test(body));
        assert(!/\b(?:new|newarray|anewarray|multianewarray|invokedynamic|clone)\b/.test(body));
    }
    console.log(`REST_FORWARDING_HOST_ONLY js=${js} java=${java} mutation_controls=6 wrapper_allocation_opcodes=0`);
} finally {rmSync(dir,{recursive:true,force:true});}

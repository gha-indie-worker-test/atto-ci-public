// Execute C as native and Wasm, and a separate Java implementation on the JVM.
// This is NOT Atto source-to-guest compiler parity evidence.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('./checked-inline-access.c', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'atto-inline-ref-'));
const limit = 1n << 32n;
const u32 = [0n,1n,2n,7n,8n,15n,16n,31n,32n,63n,64n,limit-2n,limit-1n];
const extents = [...u32, limit, limit+1n, (1n<<64n)-1n];
const oracle = (b,e,o,w) => w > 0n && b+e <= limit && o+w <= e ? b+o : limit;
const geometry = [];
for (const b of u32) for (const e of extents) for (const o of u32) for (const w of u32)
    geometry.push({args:[b,e,o,w], expected:oracle(b,e,o,w)});
const memory = [];
for (const off of [...Array.from({length:66},(_,i)=>i), 0xffffffff])
for (const width of [0,1,2,3,4,7,8,9,0xffffffff])
for (const value of [0n, 0x0123456789abcdefn, 0xffffffffffffffffn]) {
    const ok = [1,2,4,8].includes(width) && off % width === 0 && off + width <= 64;
    const buf = Buffer.alloc(64,0xa5);
    let loaded = 0n;
    if (ok) {
        const masked = value & ((1n << BigInt(8*width))-1n);
        buf.writeBigUInt64LE(value, 0); // independent encoding, then reset non-cell bytes
        const bytes = Buffer.from(buf.subarray(0,width));
        buf.fill(0xa5); bytes.copy(buf,off); loaded = masked;
    }
    memory.push({off,width,value,ok,loaded,hex:buf.toString('hex')});
}
function execute(bin,args,input) {
    const r=spawnSync(bin,args,{input,encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024});
    assert.ifError(r.error); assert.equal(r.status,0,r.stderr); assert.equal(r.stderr,''); return r.stdout;
}
try {
    const input = geometry.map(x=>'g '+x.args.join(' ')).concat(memory.map(x=>`m ${x.off} ${x.width} ${x.value}`)).join('\n')+'\n';
    const expected=geometry.map(x=>String(x.expected)).concat(memory.map(x=>`${Number(x.ok)}:${x.loaded}:${x.hex}`)).join('\n')+'\n';
    for (const opt of ['-O0','-O2']) {
        const native=join(root,'native'+opt), wasm=join(root,'module'+opt+'.wasm');
        execute('clang',['-std=c11',opt,'-Wall','-Wextra','-Werror','-fsanitize=address,undefined','-DNATIVE_DRIVER',source,'-o',native]);
        assert.equal(execute(native,[],input),expected);
        execute('clang',['--target=wasm32','-std=c11',opt,'-Wall','-Wextra','-Werror','-ffreestanding','-fno-builtin','-nostdlib','-Wl,--no-entry',...['checked_start','reset_storage','peek_byte','store_cell','load_cell'].map(x=>'-Wl,--export='+x),source,'-o',wasm]);
        const {instance}=await WebAssembly.instantiate(readFileSync(wasm),{});
        const f=instance.exports;
        for(const {args:[b,e,o,w],expected} of geometry)
            assert.equal(f.checked_start(Number(b),e,Number(o),Number(w)),expected);
        for(const x of memory) {
            f.reset_storage(); assert.equal(f.store_cell(x.off,x.width,x.value),Number(x.ok));
            assert.equal(BigInt.asUintN(64,f.load_cell(x.off,x.width)),x.loaded);
            assert.equal(Buffer.from(Array.from({length:64},(_,i)=>f.peek_byte(i))).toString('hex'),x.hex);
        }
        console.log(`REFERENCE_PASS ${opt} geometry=${geometry.length} memory=${memory.length} native+wasm`);
    }
    const javaSource = fileURLToPath(new URL('./CheckedInlineAccess.java', import.meta.url));
    execute('javac',['-Xlint:all','-Werror','-d',root,javaSource]);
    for (const mode of ['-Xint','-Xcomp']) {
        assert.equal(execute('java',[mode,'-cp',root,'CheckedInlineAccess'],input),expected);
        console.log(`REFERENCE_PASS ${mode} geometry=${geometry.length} memory=${memory.length} jvm`);
    }
} finally {rmSync(root,{recursive:true,force:true});}

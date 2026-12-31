// Candidate wire reference only: no transport authentication, runtime authority or guest implementation.
function encode(v) {
  const out=[0x98,1,1];
  const id=x=>{if(!Array.isArray(x)||x.length!==16)throw Error("id");const a=[];for(let i=0;i<16;i++){if(!Object.hasOwn(x,i))throw Error("sparse id");const b=x[i];if(!Number.isInteger(b)||b<0||b>255)throw Error("id byte");a.push(b)}if(a.every(b=>b===0))throw Error("zero id");out.push(0xc4,16,...a);return a};
  const uint=x=>{if(typeof x!=="bigint"||x<1n||x>0xffffffffffffffffn)throw Error("uint");if(x<128n){out.push(Number(x));return}const n=x<=255n?1:x<=65535n?2:x<=4294967295n?4:8;out.push({1:204,2:205,4:206,8:207}[n]);for(let i=n-1;i>=0;i--)out.push(Number((x>>BigInt(8*i))&255n))};
  const child=id(v.child);uint(v.childGeneration);const parent=id(v.parent);if(child.every((x,i)=>x===parent[i]))throw Error("self-parent");uint(v.parentGeneration);uint(v.sequence);if(![1,2,3,4].includes(v.reason))throw Error("reason");out.push(v.reason);return Uint8Array.from(out)
}
function decode(b) {
  if(!(b instanceof Uint8Array)||b.length<43||b.length>67)throw Error("size");
  if(typeof SharedArrayBuffer!=="undefined"&&b.buffer instanceof SharedArrayBuffer)throw Error("shared input");
  b=Uint8Array.from(b); // bounded owned snapshot; never parse concurrently mutable shared bytes
  let i=0;const read=()=>{if(i>=b.length)throw Error("truncated");return b[i++]};
  const expect=x=>{if(read()!==x)throw Error("tag")};
  const id=()=>{expect(196);expect(16);const a=Array.from({length:16},read);if(a.every(x=>x===0))throw Error("zero id");return a};
  const uint=()=>{const m=read();if(m>0&&m<128)return BigInt(m);const n=({204:1,205:2,206:4,207:8})[m];if(!n)throw Error("integer tag");let x=0n;for(let j=0;j<n;j++)x=(x<<8n)|BigInt(read());if(x<({1:128n,2:256n,4:65536n,8:4294967296n})[n])throw Error("noncanonical");return x};
  expect(152);expect(1);expect(1);const child=id(),childGeneration=uint(),parent=id(),parentGeneration=uint(),sequence=uint(),reason=read();if(child.every((x,j)=>x===parent[j])||![1,2,3,4].includes(reason)||i!==b.length)throw Error("shape");return {child,childGeneration,parent,parentGeneration,sequence,reason}
}
function tests() {
 const hex=x=>Array.from(x,b=>b.toString(16).padStart(2,"0")).join("");
 const bytes=h=>Uint8Array.from(h.match(/../g).map(x=>parseInt(x,16)));
 let assertions=0;const check=(x,m)=>{if(!x)throw Error(m);assertions++};
 const reject=(fn,m)=>{let failed=false;try{fn()}catch{failed=true}check(failed,m)};
 const v={child:Array(16).fill(1),childGeneration:1n,parent:Array(16).fill(2),parentGeneration:1n,sequence:1n,reason:1};
 const golden="980101c410"+"01".repeat(16)+"01c410"+"02".repeat(16)+"010101";
 const max=0xffffffffffffffffn;
 const high="980101c410"+"01".repeat(16)+"cf"+"ff".repeat(8)+"c410"+"02".repeat(16)+"cf"+"ff".repeat(8)+"cf"+"ff".repeat(8)+"04";
 const base=encode(v);
 check(hex(base)===golden,"independent minimum golden");
 check(hex(encode({...v,childGeneration:max,parentGeneration:max,sequence:max,reason:4}))===high,"independent maximum golden");
 for(const h of [golden,high]) {
   const b=bytes(h);check(hex(encode(decode(b)))===h,"golden roundtrip");
   for(let n=0;n<b.length;n++)reject(()=>decode(b.slice(0,n)),"truncation "+n);
   reject(()=>decode(Uint8Array.from([...b,0])),"trailing");
 }
 for(const n of [1n,127n,128n,255n,256n,65535n,65536n,4294967295n,4294967296n,max])for(const reason of [1,2,3,4]) {
   const w={...v,childGeneration:n,parentGeneration:n,sequence:n,reason}; const b=encode(w),d=decode(b);check(d.childGeneration===n&&d.parentGeneration===n&&d.sequence===n&&d.reason===reason,"boundary");check(hex(encode(d))===hex(b),"canonical")
 }
 const change=(index,byte)=>{const b=base.slice();b[index]=byte;return b};
 for(const [idx,allowed] of [[0,[152]],[1,[1]],[2,[1]],[3,[196]],[4,[16]],[22,[196]],[23,[16]],[42,[1,2,3,4]]])for(let n=0;n<256;n++)if(!allowed.includes(n))reject(()=>decode(change(idx,n)),"bad tag "+idx+":"+n);
 for(const idx of [21,40,41]) {
   for(const [marker,payload] of [[204,[1]],[205,[0,128]],[206,[0,0,1,0]],[207,[0,0,0,0,0,1,0,0]],[208,[1]],[209,[0,1]],[202,[0,0,0,0]],[192,[]],[195,[]]])reject(()=>decode(Uint8Array.from([...base.slice(0,idx),marker,...payload,...base.slice(idx+1)])),"illegal integer");
   reject(()=>decode(change(idx,0)),"zero integer")
 }
 reject(()=>encode({...v,sequence:0n}),"zero sequence");reject(()=>encode({...v,sequence:max+1n}),"overflow");reject(()=>encode({...v,sequence:1}),"lossy host number");reject(()=>encode({...v,reason:5}),"unknown reason");reject(()=>encode({...v,parent:v.child}),"self parent");
 const zero=base.slice();zero.fill(0,5,21);reject(()=>decode(zero),"zero child");
 const same=base.slice();same.fill(1,24,40);reject(()=>decode(same),"same parent");
 reject(()=>decode(new Uint8Array(68)),"oversize");reject(()=>decode(Array.from(base)),"nonbytes");

 // Independent hex oracle: integer width via hex digit count; no production codec calls.
 const uhex=n=>{const h=n.toString(16);if(n<128n)return h.padStart(2,"0");const w=h.length<=2?2:h.length<=4?4:h.length<=8?8:16;return ({2:"cc",4:"cd",8:"ce",16:"cf"})[w]+h.padStart(w,"0")};
 const oracle=w=>"980101c410"+hex(w.child)+uhex(w.childGeneration)+"c410"+hex(w.parent)+uhex(w.parentGeneration)+uhex(w.sequence)+uhex(BigInt(w.reason));
 const sparse=Array(16);sparse[0]=1;reject(()=>encode({...v,child:sparse}),"sparse child must not become zero-filled");reject(()=>encode({...v,parent:sparse}),"sparse parent");
 const inherited=Array(16);Object.setPrototypeOf(inherited,Object.assign(Object.create(Array.prototype),{0:1}));reject(()=>encode({...v,child:inherited}),"inherited ID bytes");
 if(typeof SharedArrayBuffer!=="undefined") {const shared=new Uint8Array(new SharedArrayBuffer(base.length));shared.set(base);reject(()=>decode(shared),"shared mutable bytes");}
 let state=0x29ac1137;const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state};
 const big=()=>((BigInt(next())<<32n)|BigInt(next()))||1n;
 for(let n=0;n<1024;n++){
   const child=Array.from({length:16},()=>next()>>>24),parent=Array.from({length:16},()=>next()>>>24);
   const w={child,parent,childGeneration:big(),parentGeneration:big(),sequence:big(),reason:1+(next()%4)};
   const b=encode(w), h=oracle(w);check(hex(b)===h,"independent oracle");check(hex(encode(decode(bytes(h))))===h,"oracle decode");
   const mutated=b.slice();mutated[next()%mutated.length]^=1+(next()%255);
   let d;try{d=decode(mutated)}catch{d=null}
   if(d)check(hex(encode(d))===hex(mutated),"accepted mutation must be canonical");else check(true,"rejected mutation");
 }
 return assertions
}
console.log(`PASS ${tests()} reference assertions`);

export { encode, decode };

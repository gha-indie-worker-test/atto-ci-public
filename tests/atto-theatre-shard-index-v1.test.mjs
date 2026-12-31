import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const raw=readFileSync(new URL("../contracts/atto-theatre-oaid-v1-goldens.json",import.meta.url));
const oa=JSON.parse(raw);
const corpus=JSON.parse(readFileSync(new URL("../contracts/atto-theatre-shard-index-v1-goldens.json",import.meta.url)));
const hash=createHash("sha1").update("blob "+raw.length+"\0").update(raw).digest("hex");
if(hash!==corpus.identity_corpus_blob)throw Error("OAID corpus blob drift");
function verify(corpus,oa) {
  const check=(ok,why)=>{if(!ok)throw Error(why);};
  const counts=[1,2,3,7,255,256,257,1024,65535,65536,1073741825,2147483647];
  check(corpus.schema==="atto.theatre.shard-index-candidate/1"&&corpus.status==="PROPOSED_HOST_ONLY","evidence or schema");
  check(corpus.algorithm==="unsigned-big-endian-256-bit-digest-modulo-fixed-virtual-shard-count","algorithm");
  check(JSON.stringify(corpus.counts)===JSON.stringify(counts),"count list");
  const expected=[...oa.vectors.map(v=>({id:v.id,sha256:v.sha256})),{id:"synthetic-zero",sha256:"00".repeat(32)},{id:"synthetic-ones",sha256:"ff".repeat(32)},{id:"synthetic-high-bit",sha256:"80"+"00".repeat(31)}];
  check(corpus.vectors.length===expected.length,"vector count");
  check(new Set(corpus.vectors.map(v=>v.id)).size===expected.length,"duplicate ID");
  const witnesses={signed:0,truncated:0,reversed:0};
  let comparisons=0;
  for(let i=0;i<expected.length;i++){
    const v=corpus.vectors[i],e=expected[i];
    check(v.id===e.id&&v.sha256===e.sha256&&/^[a-f0-9]{64}$/.test(v.sha256),"identity digest drift");
    check(v.indices.length===counts.length,"index count");
    const bytes=v.sha256.match(/../g).map(x=>parseInt(x,16));
    for(let j=0;j<counts.length;j++){
      const n=counts[j];let residue=0;
      for(const b of bytes)residue=(residue*256+b)%n;
      check(Number.isSafeInteger(v.indices[j])&&v.indices[j]===residue,"index mismatch");
      comparisons++;
      const full=BigInt("0x"+v.sha256),mod=BigInt(n);
      const signed=full>=2n**255n?full-2n**256n:full;
      if(Number((signed%mod+mod)%mod)!==residue)witnesses.signed++;
      if(Number(BigInt("0x"+v.sha256.slice(0,16))%mod)!==residue)witnesses.truncated++;
      let reverse=0;for(const b of [...bytes].reverse())reverse=(reverse*256+b)%n;
      if(reverse!==residue)witnesses.reversed++;
    }
  }
  for(const [name,n] of Object.entries(witnesses))check(n>0,"missing mutation witness "+name);
  return {comparisons,witnesses};
}
console.log(JSON.stringify(verify(corpus,oa)));

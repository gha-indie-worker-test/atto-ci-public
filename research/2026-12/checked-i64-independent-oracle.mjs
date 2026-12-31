// Independent source-corpus oracle only; never a backend execution receipt.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
function test(raw){
 const require=(v,m)=>{if(!v)throw Error(m)};
 const lo=-(1n<<63n),hi=(1n<<63n)-1n;
 const arity={sum:2,subtract:2,multiply:2,opposite:1,remainder:2};
 function parse(s){let i=0;function expr(){const t=/^(?:-?(?:0|[1-9][0-9]*)|[a-z]+)/.exec(s.slice(i));require(t,"token");i+=t[0].length;if(/^-?[0-9]/.test(t[0]))return BigInt(t[0]);require(Object.hasOwn(arity,t[0])&&s[i++]==="(","operator");const a=[];for(let j=0;j<arity[t[0]];j++){if(j)require(s[i++]===",","comma");a.push(expr());}require(s[i++]===")","closing");return [t[0],...a];}const a=expr();require(i===s.length,"trailing syntax");return a;}
 function evalTree(a){if(typeof a==="bigint")return a<lo||a>hi?{kind:"overflow"}:{kind:"value",v:a};const [op,...children]=a;const args=[];for(const child of children){const r=evalTree(child);if(r.kind!=="value")return r;args.push(r.v);}const [x,y]=args;if(op==="remainder"&&y===0n)return {kind:"zero"};const v=op==="sum"?x+y:op==="subtract"?x-y:op==="multiply"?x*y:op==="opposite"?-x:x%y;return v<lo||v>hi?{kind:"overflow"}:{kind:"value",v};}
 const seen=new Set(),counts={value:0,overflow:0,zero:0};for(const line of raw.trimEnd().split("\n")){const fields=line.split("|");require(fields.length===4,"columns");const [id,kind,src,want]=fields;require(!seen.has(id)&&Object.hasOwn(counts,kind),"inventory");seen.add(id);const got=evalTree(parse(src));require(got.kind===kind,id+" kind");if(kind==="value")require(String(got.v)===want,id+" value");else require(want===(kind==="zero"?"DIVISION_BY_ZERO":"ORES_I64_OVERFLOW"),id+" fault");counts[kind]++;}
 require(seen.size===15&&counts.value===7&&counts.overflow===7&&counts.zero===1,"census");
 const controls=[["remainder(-9223372036854775808,-1)","value","0"],["multiply(sum(9223372036854775807,1),0)","overflow"],["sum(remainder(1,0),opposite(-9223372036854775808))","zero"],["sum(opposite(-9223372036854775808),remainder(1,0))","overflow"]];
 for(const [s,k,v] of controls){const got=evalTree(parse(s));require(got.kind===k&&(k!=="value"||String(got.v)===v),"first fault control");}
 let rejected=false;try{parse("sum(opposite(-9223372036854775808),unknown(1))")}catch{rejected=true}require(rejected,"syntax validated before evaluation");
 return {cases:seen.size,controls:controls.length+1,counts};
}
const bytes=readFileSync(new URL('../../contracts/checked-i64-all-backends-v1/cases.tsv',import.meta.url));
if(createHash('sha256').update(bytes).digest('hex')!=='e56dfccea11757ff18fc72a81ba5d643380e69184ab309eedf45e1e7b940e133')throw Error('corpus changed');
console.log(JSON.stringify({sourceOnly:true,...test(bytes.toString('utf8'))}));

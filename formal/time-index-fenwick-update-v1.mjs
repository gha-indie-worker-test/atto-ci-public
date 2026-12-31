// Independent mathematical oracle. Bounded and boundary exploration only.
const min=-(1n<<63n),max=(1n<<63n)-1n;
let count=0,accepted=0,rejected=0,naive=0;
for(const [values,l,h] of [[Array.from({length:32},(_,i)=>BigInt(i-16)),-16n,15n],[[min,min+1n,min+2n,-2n,-1n,0n,1n,2n,max-2n,max-1n,max],min,max]]){
 const fits=x=>x>=l&&x<=h;
 const add=(a,b)=>b>0n&&a>h-b||b<0n&&a<l-b?null:a+b;
 for(const c of values)for(const o of values)for(const n of values){
  const exact=c-o+n,want=fits(exact)?exact:null;
  const got=((o>=0n&&n>=0n)||(o<0n&&n<0n))?add(c,n-o):(o>0n&&c<l+o||o<0n&&c>h+o)?null:add(c-o,n);
  if(got!==want)throw Error('refinement');
  if(got===null)rejected++;else accepted++;
  if((fits(c-o)?add(c-o,n):null)!==want)naive++;
  count++;
 }
}
if(count!==34099||!accepted||!rejected||!naive)throw Error('vacuous');
console.log(JSON.stringify({count,accepted,rejected,naive,evidence:'BOUNDED_HOST_REFERENCE_ONLY'}));

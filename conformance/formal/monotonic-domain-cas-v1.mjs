import assert from 'node:assert/strict';
let states=0,first=0,second=0,both=0,retired=0;
const max=14;
for(let initial=0;initial<=max;initial++)for(let sa=0;sa<=initial;sa++)for(const fa of [false,true]){
 const a=sa===initial&&sa<max&&!fa;
 const mid=a?initial+1:initial;
 for(let sb=0;sb<=mid;sb++)for(const fb of [false,true]){
  const b=sb===mid&&sb<max&&!fb, final=b?mid+1:mid;
  assert(final>=mid&&mid>=initial&&final<=max);
  if(a)assert(mid>0&&mid>initial);
  if(b)assert(final>0&&final>mid);
  if(a&&b)assert(mid!==final&&sa!==sb);
  if(initial===max)assert(!a&&!b&&final===max);
  if(!a)assert.equal(mid,initial);
  if(!b)assert.equal(final,mid);
  states++;first+=Number(a);second+=Number(b);both+=Number(a&&b);retired+=Number(final===max);
 }
}
console.log(JSON.stringify({states,first,second,both,retired}));

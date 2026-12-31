// The rows are declared independently of any compiler. Each valid inner
// implementation makes its minimum number of calls. Contract inclusion
// therefore has to be checked even where the current body meets both.
const forms=[
  ['never',0,0],['optional',0,1],['once',1,1],['many',0,Infinity],['some',1,Infinity],
  ['exactly(1)',1,1],['exactly(3)',3,3],['at_least(0)',0,Infinity],
  ['at_least(2)',2,Infinity],['at_most(0)',0,0],['at_most(3)',0,3],
  ['between(2,5)',2,5],['between(1,1)',1,1],['at_most(4294967295)',0,4294967295]
];
const annotation='E_CALLBACK_ANNOTATION';
function program(outer,inner,calls){
  return `fnc relay(@${outer} Fnc<int,int> op, int v): int { return apply(op::ref,v); }
fnc apply(@${inner} Fnc<int,int> f, int x): int { return ${'f('.repeat(calls)}x${')'.repeat(calls)}; }
fnc step(int n): int { return n * 2 + 1; }
pub fnc main(): int { return relay(step,4); }
`;
}
export const bounds=[];
for(const [outer,min,max] of forms){
  for(const [inner,lo,hi] of forms){
    const value=lo<min||hi>max?annotation:5*(2**lo)-1;
    bounds.push({id:outer+'->'+inner,source:program(outer,inner,lo),value});
  }
}
for(const [inner,calls,value] of [
  ['between(2,5)',5,159],['at_least(2)',4,79],['between(0,0)',0,4],
  ['exactly(2)',1,'E_CALLBACK_MIN'],['exactly(2)',3,'E_CALLBACK_MAX'],
  ['between(2,5)',1,'E_CALLBACK_MIN'],['between(2,5)',6,'E_CALLBACK_MAX'],
  ['at_most(0)',1,'E_CALLBACK_MAX'],['at_least(4294967295)',0,'E_CALLBACK_MIN'],
  ['exactly(0)',0,annotation],['between(3,2)',3,annotation],
  ['at_most(4294967296)',0,annotation],['exactly(1) @once',1,annotation],
  ['between(1)',1,annotation],['exactly()',1,annotation],['at_least(-1)',1,annotation]
]){
  bounds.push({id:'body-'+inner+'-'+calls,source:program('many',inner,calls),value});
}

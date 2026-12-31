// Inputs are identical across backends. Never pass the oracle to an adapter.
const sub='fnc sub(int a,int b):int{return a-b;} ';
const alias='const f=sub::ref;';
const make='type Handler = (int). => int; fnc make(int bias,int scale): Handler {return |x| -> x*scale+bias;} ';
const zero='fnc answer():int{return 42;} ';
export const cases=[];
function add(id,decl,locals,expr,value){
  const source=decl+'pub fnc main():int{'+locals+'return '+expr+';}';
  cases.push({id,source,value});
}
for(const [form,locals,name] of [['direct','','sub'],['alias',alias,'f'],['mixed',alias,'sub'],['chain',alias+'const g=f::ref;','g']]){
  for(const [kind,expr,n] of [['ordinary','(47,5)',42],['call','::call 47,5',42],['do','::do 5,47',-42],['arity','::arity!',2]])
    add(form+'-'+kind,sub,locals,name+expr,n);
}
for(const [i,expr] of ['answer::call!','answer::do!','answer::arity!'].entries())
  add('zero-'+i,zero,'',expr,i===2?0:42);
for(const [i,expr] of ['h(10)','h::call 10','h::do 10','h::arity!'].entries())
  add('snapshot-'+i,make,'const h=make(2,4);',expr,i===3?1:42);
add('snapshot-alias',make,'const h=make(2,4);const g=h::ref;','g(10)',42);
for(const [i,expr] of ['f::arity','f::arity::ref','f::ref!','f::ref(1,2)','f ::call 47,5','f:: call 47,5','f::call!','f::do 47','f::do 47,5,1','f','unknown(47,5)'].entries())
  add('invalid-'+i,sub,alias,expr,null);
add('unknown-capture',make.replace('scale+bias','scale+other'),'const h=make(2,4);','h(10)',null);

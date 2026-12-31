// Host-only finite admission model. Ordinary nonprimitive formals only; excludes retained shared formals, actor transport, CFG, lifetime and allocation refinement. The abstract copy flags assume independently authenticated source readability and copy plans. No guest certification.
function verify(){
 const formals=["T","borrow! T","mut T","borrow! mut T","take! T"];
 const actuals=["plain","borrow!","mut","borrow! mut","take!","move!","copy!","copy!!","share!","share!!"];
 const sources=["unique","readonly-loan","mutable-loan","frozen-shared","moved"];
 const states=["none","read","write"];
 let cases=0,accepted=0,denied=0;
 const mutants={implicitWriter:0,moveBorrow:0,undefinedShare:0,ignoreLoan:0};
 function decide(f,a,s,l,w,copyOK,deepOK,mutant=""){
  if(s==="moved")return false;
  const mode=f==="take! T"?"own":f.includes("mut")?"write":"read";
  if(w&&mode==="read"&&mutant!=="implicitWriter")return false;
  if(a==="share!!")return mutant==="undefinedShare";
  if(mode==="own")return (a==="take!"||a==="move!")&&(s==="unique"||mutant==="moveBorrow")&&(l==="none"||mutant==="ignoreLoan");
  if(mode==="write")return (a==="mut"||a==="borrow! mut")&&(s==="unique"||s==="mutable-loan")&&l==="none";
  if(a==="copy!")return copyOK&&l!=="write";
  if(a==="copy!!")return deepOK&&l!=="write";
  return (a==="plain"||a==="borrow!")&&l!=="write";
 }
 for(const f of formals)for(const a of actuals)for(const s of sources)for(const l of states)for(const w of [false,true])for(const copyOK of [false,true])for(const deepOK of [false,true]){
  const got=decide(f,a,s,l,w,copyOK,deepOK);
  const read=f==="T"||f==="borrow! T",write=f==="mut T"||f==="borrow! mut T";
  const expected=s!=="moved"&&!(read&&w)&&(
   read&&l!=="write"&&(["plain","borrow!"].includes(a)||(a==="copy!"&&copyOK)||(a==="copy!!"&&deepOK))||
   write&&l==="none"&&["unique","mutable-loan"].includes(s)&&["mut","borrow! mut"].includes(a)||
   !read&&!write&&s==="unique"&&l==="none"&&["take!","move!"].includes(a));
  if(got!==expected)throw Error(JSON.stringify({f,a,s,l,w,copyOK,deepOK}));
  cases++;got?accepted++:denied++;
  for(const m of Object.keys(mutants))if(decide(f,a,s,l,w,copyOK,deepOK,m)!==expected)mutants[m]++;
 }
 if(Object.values(mutants).some(n=>!n))throw Error("undetected mutant");
 return {cases,accepted,denied,mutants};
}
console.log(JSON.stringify(verify()));

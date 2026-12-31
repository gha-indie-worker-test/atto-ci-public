// Standalone bounded reference model; NOT compiler/guest evidence.
function checkModel(){
  const require=(p,msg)=>{if(!p)throw Error(msg)};
  let schemaCases=0,layoutCases=0,cells=0,mutants=0;
  function resolve(expected,explicit,form,entries){
    if(!expected|| (explicit!==null&&explicit!==expected) || !["explicit","paren","brace"].includes(form))return null;
    const slots=[null,null,null], trace=[];
    for(const [name,value] of entries){
      const i=["x","y","velocity"].indexOf(name);
      if(i<0||slots[i]!==null||typeof value!=="bigint"||value<-(1n<<63n)||value>((1n<<63n)-1n))return null;
      slots[i]=value;trace.push(name);
    }
    return slots.includes(null)?null:{nominal:expected,slots,trace};
  }
  function enumerate(prefix,n,fn){if(!n){fn(prefix);return}for(const name of ["x","y","velocity","unknown"])enumerate([...prefix,name],n-1,fn)}
  for(let n=0;n<=4;n++)enumerate([],n,names=>{
    let entries=names.map((name,i)=>[name,BigInt(i+1)]);
    let valid=names.length===3&&new Set(names).size===3&&!names.includes("unknown");
    for(const expected of ["Particle","SameShape",null])for(const explicit of [null,"Particle","SameShape"])for(const form of ["explicit","paren","brace","new"]){
      let out=resolve(expected,explicit,form,entries);
      let ok=Boolean(expected)&&(!explicit||explicit===expected)&&form!=="new"&&valid;
      require(Boolean(out)===ok,"incorrect admission");schemaCases++;
      if(out){require(out.nominal===expected,"nominal mismatch");require(out.trace.join(",")===names.join(","),"source order");for(let j=0;j<3;j++)require(out.slots[j]===entries.find(x=>x[0]===["x","y","velocity"][j])[1],"slot mapping")}
    }
  });
  for(const val of [-(1n<<63n)-1n,1n<<63n,"1",1]){require(resolve("Particle",null,"paren",[["x",val],["y",0n],["velocity",0n]])===null,"invalid scalar");schemaCases++}
  function offset(layout,n,f,w,i,j){
    if(i<0||i>=n||j<0||j>=f)return null;
    return layout==="aos"?i*f+j:layout==="soa"?j*n+i:Math.floor(i/w)*f*w+j*w+i%w;
  }
  for(let n=0;n<=65;n++)for(let f=1;f<=8;f++)for(const [layout,w] of [["aos",1],["soa",1],...Array.from({length:16},(_,i)=>["aosoa",i+1])]){
    let capacity=layout==="aosoa"?Math.ceil(n/w)*f*w:n*f;
    let occupied=new Set();
    for(let i=0;i<n;i++)for(let j=0;j<f;j++){
      let o=offset(layout,n,f,w,i,j);
      require(Number.isSafeInteger(o)&&o>=0&&o<capacity&&!occupied.has(o),"bad cell");
      occupied.add(o);cells++;
    }
    require(occupied.size===n*f,"lost cell");require(offset(layout,n,f,w,n,0)===null,"tail accepted");require(offset(layout,n,f,w,-1,0)===null,"negative index");require(offset(layout,n,f,w,0,f)===null,"bad field");layoutCases++;
  }
  // Negative controls: an implementation accepting shape-only construction,
  // collapsing the field coordinate, or admitting padded tails violates the model.
  require(resolve("Particle","SameShape","explicit",[["x",1n],["y",2n],["velocity",3n]])===null,"shape mutant");mutants++;
  require(offset("aosoa",5,3,4,4,0)!==offset("aosoa",5,3,4,4,1),"alias mutant");mutants++;
  require(offset("aosoa",5,3,4,5,0)===null&&Math.ceil(5/4)*4>5,"padding mutant");mutants++;
  require(resolve("Particle",null,"new",[["x",1n],["y",2n],["velocity",3n]])===null,"allocation mutant");mutants++;
  return {schemaCases,layoutCases,cells,negativeControls:mutants};
}
console.log(JSON.stringify(checkModel()));

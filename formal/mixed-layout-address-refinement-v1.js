// Bounded mixed-size AoS/SoA/AoSoA reference model, independent sequential layout oracle.
// Offsets relative to an appropriately aligned base. Not production compiler, allocator or host GC evidence.
function verifyMixedLayout() {
  // Small exhaustive schemas with intentionally nonmultiple sizes and alignments.
  const shapes=[{s:1,a:1},{s:3,a:2},{s:5,a:4},{s:8,a:8},{s:9,a:8},{s:2,a:16}];
  const layouts=[["aos",1],["soa",1],...([1,2,3,4,7,8].map(w=>["aosoa",w]))];
  const align=(x,a)=>Math.ceil(x/a)*a;
  const ids=(i,j)=>i+":"+j;
  function oracle(fs,n,kind,w){
    let c=0;const offsets=new Map();
    const A=Math.max(...fs.map(f=>f.a));
    function cell(i,j){
      const f=fs[j];
      while(c%f.a)c++;
      if(i<n)offsets.set(ids(i,j),c);
      c+=f.s;
      // Reserve the entire aligned slot even for final field.
      while(c%f.a)c++;
    }
    if(kind==="aos"){
      for(let i=0;i<n;i++){
        for(let j=0;j<fs.length;j++)cell(i,j);
        while(c%A)c++;
      }
    }else if(kind==="soa"){
      for(let j=0;j<fs.length;j++){
        while(c%fs[j].a)c++;
        for(let i=0;i<n;i++)cell(i,j);
      }
    }else{
      for(let b=0;b<Math.ceil(n/w);b++){
        for(let j=0;j<fs.length;j++)for(let k=0;k<w;k++)cell(b*w+k,j);
        while(c%A)c++;
      }
    }
    return {offsets,total:c};
  }
  function plan(fs,n,kind,w,mutant=""){
    const count=kind==="aos"?1:kind==="soa"?n:w;
    let c=0;const off=[],stride=[];
    for(const f of fs){
      c=align(c,f.a);off.push(c);
      const st=mutant==="raw_stride"?f.s:align(f.s,f.a);
      stride.push(st);c+=st*count;
    }
    const A=Math.max(...fs.map(f=>f.a));
    const block=mutant==="no_tail_alignment"?c:align(c,A);
    const total=kind==="aos"?block*n:kind==="soa"?c:block*Math.ceil(n/w);
    return {total,offset(i,j){
      if((mutant!=="negative_element"&&i<0)||(mutant!=="past_end"&&i>=(mutant==="padded_access"&&kind==="aosoa"?Math.ceil(n/w)*w:n))||(mutant!=="negative_field"&&j<0)||(mutant!=="past_field"&&j>=fs.length))return null;
      const base=kind==="aos"?i*block:kind==="soa"?0:Math.floor(i/w)*block;
      const lane=kind==="aos"?0:kind==="soa"?i:i%w;
      return base+off[j]+stride[j]*lane;
    }};
  }
  function* schemas(n,p=[]){if(n===0){yield p;return;}for(const f of shapes)yield*schemas(n-1,[...p,f]);}
  let cases=0,cells=0,boundaryChecks=0;const boundaryKilled={negative_element:0,past_end:0,negative_field:0,past_field:0};const killed={raw_stride:0,no_tail_alignment:0,padded_access:0};
  for(let fields=1;fields<=3;fields++)for(const fs of schemas(fields))for(let n=0;n<=17;n++)for(const [kind,w] of layouts){
    const ref=oracle(fs,n,kind,w),p=plan(fs,n,kind,w);
    if(ref.total!==p.total)throw Error("extent mismatch");
    const spans=[];
    for(let i=0;i<n;i++)for(let j=0;j<fs.length;j++){
      const o=p.offset(i,j),f=fs[j];
      if(o!==ref.offsets.get(ids(i,j))||o%f.a||o+f.s>p.total)throw Error("offset mismatch");
      spans.push([o,o+f.s]);cells++;
    }
    spans.sort((a,b)=>a[0]-b[0]);for(let i=1;i<spans.length;i++)if(spans[i-1][1]>spans[i][0])throw Error("overlap");
    if(p.offset(n,0)!==null||p.offset(-1,0)!==null||p.offset(0,fs.length)!==null)throw Error("bounds");
    // Cross product over every signed integer boundary in this finite model.
    // The independent oracle only has entries for actual logical cells.
    const bad=[];
    for(let i=-1;i<=n+1;i++)for(let j=-1;j<=fs.length+1;j++){
      const expected=ref.offsets.has(ids(i,j))?ref.offsets.get(ids(i,j)):null;
      if(expected===null){bad.push([i,j]);boundaryChecks++;}
      if(p.offset(i,j)!==expected)throw Error("logical coordinate mismatch");
    }
    for(const m of Object.keys(boundaryKilled)){
      const q=plan(fs,n,kind,w,m);
      if(bad.some(([i,j])=>q.offset(i,j)!==null))boundaryKilled[m]++;
    }
    for(const m of Object.keys(killed)){
      const q=plan(fs,n,kind,w,m);
      if(q.total!==ref.total||q.offset(n,0)!==null||[...ref.offsets].some(([key,v])=>{const [i,j]=key.split(":").map(Number);return q.offset(i,j)!==v;}))killed[m]++;
    }
    cases++;
  }
  if(Object.values(killed).some(x=>x===0))throw Error("mutation survived");
  // Per schema with k fields and length n, (n+3)(k+3)-nk = 3n+3k+9.
  let expectedBoundaryChecks=0;
  for(let k=1;k<=3;k++)for(let n=0;n<=17;n++)expectedBoundaryChecks+=6**k*8*(3*n+3*k+9);
  if(boundaryChecks!==expectedBoundaryChecks||Object.values(boundaryKilled).some(x=>x===0))throw Error("boundary census or mutation coverage");
  return {cases,cells,killed,boundaryChecks,boundaryKilled};
}
console.log(JSON.stringify(verifyMixedLayout()));

// Bounded structural refinement of the native scalar source renderer.
// Oracle is an independent recursive-descent grammar, not the renderer.
// Atom names stand for already-resolved slots/literals; no runtime ABI proof.
function verify(){
  const prec=op=>op==='*'?2:1;
  const render=(t,min=0,mut='')=>{
    if(typeof t==='string')return t;
    if(t[0]==='neg')return '(-('+render(t[1],0,mut)+'))';
    const p=prec(t[0]);
    const left=render(t[1],p+(mut==='left-overgroup'?1:0),mut);
    const right=render(t[2],p+(mut==='drop-right-group'?0:1),mut);
    const text=left+' '+t[0]+' '+right;
    return (mut==='drop-all-group'?false:mut==='group-equal'?p<=min:p<min)?'('+text+')':text;
  };
  function parse(text){
    const tokens=text.match(/[a-z]+|[()+*-]/g)||[];
    let i=0;
    function atom(){
      const x=tokens[i++];
      if(x==='-')return ['neg',atom()];
      if(x==='('){const v=sum();if(tokens[i++]!==')')throw Error('group');return v;}
      if(x!=='a'&&x!=='b')throw Error('atom');
      return x;
    }
    function product(){let v=atom();while(tokens[i]==='*'){i++;v=['*',v,atom()];}return v;}
    function sum(){let v=product();while(tokens[i]==='+'||tokens[i]==='-'){const op=tokens[i++];v=[op,v,product()];}return v;}
    const t=sum();if(i!==tokens.length)throw Error('trailing');return t;
  }
  // Independent exact tree comparison, not mathematical reassociation.
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const cache=new Map();
  function trees(n){
    if(cache.has(n))return cache.get(n);
    let all=[];
    if(n===1)all=['a','b',['neg','a'],['neg','b']];
    else for(let k=1;k<n;k++)for(const l of trees(k))for(const r of trees(n-k))for(const op of ['+','-','*'])all.push([op,l,r]);
    cache.set(n,all);return all;
  }
  const mutants=['drop-right-group','drop-all-group'],killed=new Set();
  let cases=0,redundantLeft=0,maxText=0;
  for(let n=1;n<=5;n++)for(const t of trees(n)){
    const s=render(t),actual=parse(s);
    if(!equal(t,actual))throw Error('refinement '+s);
    cases++;maxText=Math.max(maxText,s.length);
    // The overgrouped variant is semantically correct but imposes needless
    // parser nesting. Require a concrete reduction, not a false mutant kill.
    const more=render(t,0,'left-overgroup');
    if(!equal(t,parse(more)))throw Error('overgroup semantic mismatch');
    if(more.length>s.length)redundantLeft++;
    for(const m of mutants)if(!killed.has(m)&&!equal(t,parse(render(t,0,m))))killed.add(m);
  }
  if(killed.size!==2||!redundantLeft)throw Error('incomplete sensitivity');
  return {cases,maxText,redundantLeft,mutantsRejected:killed.size};
}
console.log(JSON.stringify(verify()));

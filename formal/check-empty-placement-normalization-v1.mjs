// Exhaustive bounded token-sequence reference only, not a real parser or compiler proof.
function verify() {
  // Model token-level normalization only, not lexing, parsing or guest execution.
  const tokens=["with","{","}","id",":",",","value"];
  const exact=["with","{","}"];
  let cases=0,accepted=0,denied=0;
  const mutants={prefixOnly:0,dropNonempty:0,ignoreInline:0,ignorePayload:0,ignoreBody:0};
  function check(a) {
    for(const inline of [false,true])for(const payloadSupported of [false,true])for(const bodyPresent of [false,true]){
      cases++;
      const policyEmpty=a.length===3&&a.every((v,i)=>v===exact[i]);
      const baseline=policyEmpty&&!inline&&payloadSupported&&bodyPresent;
      const normalize=a.join(" ")==="with { }"&&!inline&&payloadSupported&&bodyPresent;
      if(normalize!==baseline)throw Error("normalization mismatch");
      if(normalize)accepted++;else denied++;
      const wrong={
        prefixOnly:a.slice(0,3).join(" ")==="with { }"&&!inline&&payloadSupported&&bodyPresent,
        dropNonempty:a[0]==="with"&&a[1]==="{"&&a.at(-1)==="}"&&!inline&&payloadSupported&&bodyPresent,
        ignoreInline:policyEmpty&&payloadSupported&&bodyPresent,
        ignorePayload:policyEmpty&&!inline&&bodyPresent,
        ignoreBody:policyEmpty&&!inline&&payloadSupported
      };
      for(const m of Object.keys(mutants))if(wrong[m]!==baseline)mutants[m]++;
    }
  }
  function visit(a){check(a);if(a.length<5)for(const t of tokens)visit([...a,t]);}
  visit([]);
  for(const v of Object.values(mutants))if(!v)throw Error("negative control survived");
  return {cases,accepted,denied,mutants};
}
console.log(JSON.stringify(verify()));

function verifyOrderedDispatch() {
  const arms = [];
  for (const tag of [-1, 0, 1, 2]) for (const guarded of [false, true]) arms.push({tag, guarded});
  // Guard outcomes: false=0, true=1, throw=2. Trace includes only observable
  // guard evaluations and the chosen body or exceptional exit.
  function reference(seq, tag, outcomes) {
    const trace = [];
    for (let i = 0; i < seq.length; i++) {
      const a = seq[i];
      if (a.tag !== -1 && a.tag !== tag) continue;
      if (a.guarded) {
        trace.push(i);
        if (outcomes[i] === 2) return [trace, "throw", i];
        if (outcomes[i] === 0) continue;
      }
      return [trace, "body", i];
    }
    return [trace, "no-match", -1];
  }
  function plan(seq, mutant) {
    return [0, 1, 2].map(tag => {
      const list = [];
      for (let i = 0; i < seq.length; i++) {
        const a = seq[i];
        if (a.tag === -1 || a.tag === tag || (mutant === 3 && a.guarded)) list.push(i);
      }
      if (mutant === 1) list.reverse();
      return list;
    });
  }
  function execute(seq, list, outcomes, mutant) {
    const trace = [];
    for (const i of list) {
      if (seq[i].guarded && mutant !== 2) {
        trace.push(i);
        if (outcomes[i] === 2) return [trace, "throw", i];
        if (outcomes[i] === 0) continue;
      }
      return [trace, "body", i];
    }
    return [trace, "no-match", -1];
  }
  const equal = (a, b) => a[1] === b[1] && a[2] === b[2] &&
    a[0].length === b[0].length && a[0].every((v,i) => v === b[0][i]);
  let sequences = 0, cases = 0, body = 0, thrown = 0, missed = 0;
  const detected = [0, 0, 0];
  function visit(seq) {
    sequences++;
    const plans = [0,1,2,3].map(m => plan(seq,m));
    for (let n = 0; n < 3 ** seq.length; n++) {
      const outcomes = seq.map((_,i) => Math.floor(n / 3 ** i) % 3);
      for (const tag of [0,1,2]) {
        cases++;
        const expected = reference(seq,tag,outcomes);
        if (!equal(expected,execute(seq,plans[0][tag],outcomes,0))) throw Error("dispatch mismatch");
        if (expected[1] === "body") body++;
        else if (expected[1] === "throw") thrown++;
        else missed++;
        for (let m=1;m<=3;m++) if (!equal(expected,execute(seq,plans[m][tag],outcomes,m))) detected[m-1]++;
      }
    }
    if (seq.length < 4) for (const arm of arms) visit([...seq,arm]);
  }
  visit([]);
  const expectedCases = 3 * [0,1,2,3,4].reduce((n,k) => n + 24 ** k,0);
  if (sequences !== 4681 || cases !== expectedCases || body + thrown + missed !== cases ||
      detected.some(n => n === 0)) throw Error(JSON.stringify({sequences,cases,body,thrown,missed,detected}));
  return {sequences,cases,body,thrown,missed,detected};
}
console.log(JSON.stringify(verifyOrderedDispatch()));

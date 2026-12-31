// Numbered source inventory, separate from rendering and deployment checks.
export function assertPaperInventory(entries, expected) {
  const byNumber = new Map(), actual = new Set();
  for (const {name, regular} of entries) {
    if (!/^\d.*\.(?:md|html)$/i.test(name)) continue;
    if (!regular || !/^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.(?:md|html)$/.test(name)) throw Error("invalid numbered paper: "+name);
    const number = name.slice(0,2);
    if (byNumber.has(number)) throw Error("duplicate paper number "+number+": "+byNumber.get(number)+" and "+name);
    byNumber.set(number,name); actual.add(name);
  }
  if (new Set(expected).size !== expected.length || new Set(expected.map(x=>x.slice(0,2))).size !== expected.length) throw Error("duplicate expected inventory");
  for (const name of expected) if (!actual.has(name)) throw Error("missing paper: "+name);
  for (const name of actual) if (!expected.includes(name)) throw Error("unlisted paper: "+name);
  return actual.size;
}

export function inventorySelfTest() {
  const expected=["01-alpha.md","02-beta.html"];
  const baseline=expected.map(name=>({name,regular:true}));
  if (assertPaperInventory([...baseline,{name:"README.md",regular:true}],expected)!==2) throw Error("baseline count");
  const controls=[
    [[...baseline,{name:"01-other.md",regular:true}],expected,"duplicate paper number"],
    [[...baseline,{name:"03-extra.md",regular:true}],expected,"unlisted paper"],
    [baseline.slice(0,1),expected,"missing paper"],
    [[{name:"01-alpha.md",regular:false},baseline[1]],expected,"invalid numbered paper"],
    [[...baseline,{name:"03-UPPER.MD",regular:true}],expected,"invalid numbered paper"],
    [baseline,[...expected,"02-other.md"],"duplicate expected inventory"],
    [[...baseline,{name:"1-short.md",regular:true}],expected,"invalid numbered paper"],
    [[...baseline,{name:"02-beta.md",regular:true}],expected,"duplicate paper number"],
    [[...baseline,{name:"70-par-inspired-actor-protocols.md",regular:true}],expected,"unlisted paper"],
    [[...baseline,{name:"00-malformed_.html",regular:true}],expected,"invalid numbered paper"],
    [[...baseline,{name:"03-orphan.HTML",regular:false}],expected,"invalid numbered paper"]
  ];
  for (const [entries,want,diagnostic] of controls) {
    let message="";try{assertPaperInventory(entries,want)}catch(error){message=String(error.message)}
    if (!message.startsWith(diagnostic)) throw Error("negative control failed: "+diagnostic+" got "+message);
  }
  return controls.length;
}

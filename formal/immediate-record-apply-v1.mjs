// Finite static Record apply refinement model (not production compiler proof).
// Distinct integer literals and names expose wrong slot order and duplicate handling.
function spec(formals, fields) {
  if (fields.some(([name, value]) => !formals.includes(name) || !Number.isSafeInteger(value))) return null;
  if (fields.length !== formals.length || new Set(fields.map(([name]) => name)).size !== fields.length) return null;
  return formals.map(name => fields.find(([n]) => n === name)[1]);
}
function lowered(formals, fields, mutant = "") {
  const slots = new Array(formals.length).fill(null);
  for (const [name, value] of fields) {
    const index = formals.indexOf(name);
    if (index < 0 || !Number.isSafeInteger(value)) return null;
    if (slots[index] !== null && mutant !== "duplicate") return null;
    slots[index] = value;
  }
  if (slots.some(v => v === null)) return null;
  return mutant === "positional" ? fields.map(f => f[1]) : slots;
}
function* lists(domain, depth, prefix = []) {
  yield prefix;
  if (depth > 0) for (const item of domain) yield* lists(domain, depth - 1, [...prefix, item]);
}
const eq = (a,b) => JSON.stringify(a) === JSON.stringify(b);
let checked = 0, admitted = 0, duplicateMutant = 0, orderMutant = 0;
for (let arity = 0; arity <= 3; arity++) {
  const formals = ["a", "b", "c"].slice(0, arity);
  const domain = [...formals, "unknown"].flatMap(n => [11, 22, "effectful"].map(v => [n,v]));
  for (const fields of lists(domain, arity + 1)) {
    const expected = spec(formals, fields);
    if (!eq(expected, lowered(formals, fields))) throw Error("refinement counterexample " + JSON.stringify({formals,fields}));
    checked++; if (expected !== null) admitted++;
    if (!eq(expected, lowered(formals, fields, "duplicate"))) duplicateMutant++;
    if (!eq(expected, lowered(formals, fields, "positional"))) orderMutant++;
  }
}
if (duplicateMutant === 0 || orderMutant === 0) throw Error("mutant escaped");
const result = {checked, admitted, rejected:checked-admitted, duplicateMutant, orderMutant};
console.log(JSON.stringify(result));

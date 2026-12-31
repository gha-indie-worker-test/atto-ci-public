// CBC21 source-free reference oracle for HU-M (migrate totality), HU-L2 (no
// duplicated state) and HU-E1 (effect non-widening). It works on state
// descriptors, not .atto source: it is NOT a compiler and NOT guest evidence.
// Spec: atto-lang/atto-spec#680 proposals/cbc-verified-hot-upgrade-v1.md.
//
// Descriptor: { fields: [{ name, type, linear?: bool }], effects?: [string] }
// Migration:  { assign: { <newField>: { from: <oldField>, convert?: string } | { default: any } },
//               drop:   { <oldField>: { cleanup?: 'authorized' } },
//               effects?: [string] }   // effects performed by migrate itself
// Admission:  { effects?: [string] }  // effects the trusted deployer admitted for N+1

const sameSchema = (a, b) =>
  a.fields.length === b.fields.length &&
  a.fields.every((f, i) => {
    const g = b.fields[i];
    return g && f.name === g.name && f.type === g.type && !!f.linear === !!g.linear;
  });

// This descriptor oracle cannot prove that an allocation is staged/bounded.
// Until a typed proof is supplied, accept only an empty migration effect row.
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x) &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const nonblank = x => typeof x === 'string' && x.length > 0 && x.trim() === x;
const effectsValid = x => x === undefined || (Array.isArray(x) && x.every(nonblank));
const descriptorValid = d => record(d) && Array.isArray(d.fields) &&
  d.fields.every(f => record(f) && nonblank(f.name) && nonblank(f.type) &&
    (f.linear === undefined || typeof f.linear === 'boolean')) &&
  new Set(d.fields.map(f => f.name)).size === d.fields.length && effectsValid(d.effects);

export function checkUpgrade(oldDesc, newDesc, migration, admission = {}) {
  const errors = [];
  const err = (code, detail) => errors.push({ code, detail });

  if (!descriptorValid(oldDesc) || !descriptorValid(newDesc) ||
      !record(admission) || !effectsValid(admission.effects) ||
      (migration != null && (!record(migration) || !effectsValid(migration.effects) ||
        (migration.assign !== undefined && !record(migration.assign)) ||
        (migration.drop !== undefined && !record(migration.drop))))) {
    err('E_UPGRADE_INVALID_DESCRIPTOR', 'malformed or duplicate state descriptor');
    return { ok: false, errors };
  }

  // HU-E1: N+1 handler effect row must be a subset of N's plus explicit admission.
  const allowed = new Set([...(oldDesc.effects ?? []), ...(admission.effects ?? [])]);
  for (const e of newDesc.effects ?? []) {
    if (!allowed.has(e)) err('E_UPGRADE_EFFECT_WIDENED', e);
  }

  // HU-M4: identical schemas need no migrate; differing ones require it.
  if (!migration) {
    if (!sameSchema(oldDesc, newDesc)) err('E_UPGRADE_MIGRATE_MISSING', 'schemas differ');
    return { ok: errors.length === 0, errors };
  }

  // HU-M3: migrate is pure and bounded.
  for (const e of migration.effects ?? []) {
    err('E_UPGRADE_MIGRATE_IMPURE', e);
  }

  const oldByName = new Map(oldDesc.fields.map(f => [f.name, f]));
  const uses = new Map(oldDesc.fields.map(f => [f.name, 0]));
  const assign = migration.assign ?? {};
  const drop = migration.drop ?? {};

  // HU-M1: every new field has exactly one source.
  for (const nf of newDesc.fields) {
    const src = Object.hasOwn(assign, nf.name) ? assign[nf.name] : undefined;
    if (!record(src) || (Object.hasOwn(src, 'from') === Object.hasOwn(src, 'default'))) {
      err('E_UPGRADE_FIELD_UNSOURCED', nf.name);
      continue;
    }
    if (Object.hasOwn(src, 'default')) {
      if (nf.linear) err('E_UPGRADE_FIELD_UNSOURCED', `${nf.name}: linear field cannot be defaulted`);
      continue;
    }
    const of = oldByName.get(src.from);
    if (!of) { err('E_UPGRADE_FIELD_UNSOURCED', `${nf.name}: unknown source ${src.from}`); continue; }
    if (!!of.linear !== !!nf.linear) err('E_UPGRADE_LINEAR_FIELD_LOST', `${nf.name}: linear classification changed without a typed resource proof`);
    if (of.type !== nf.type && !nonblank(src.convert)) err('E_UPGRADE_FIELD_UNSOURCED', `${nf.name}: ${of.type} -> ${nf.type} needs convert`);
    uses.set(of.name, uses.get(of.name) + 1);
  }
  for (const name of Object.keys(assign)) {
    if (!newDesc.fields.some(f => f.name === name)) err('E_UPGRADE_FIELD_UNSOURCED', `assign to unknown field ${name}`);
  }

  // HU-M2 / HU-L2: every old field is consumed exactly once (move, convert or drop).
  for (const [name, d] of Object.entries(drop)) {
    if (!oldByName.has(name)) { err('E_UPGRADE_FIELD_UNSOURCED', `drop of unknown field ${name}`); continue; }
    if (!record(d)) { err('E_UPGRADE_INVALID_DESCRIPTOR', `malformed drop ${name}`); continue; }
    if (oldByName.get(name).linear && d.cleanup !== 'authorized') err('E_UPGRADE_LINEAR_FIELD_LOST', `${name}: linear drop needs authorized cleanup`);
    uses.set(name, uses.get(name) + 1);
  }
  for (const f of oldDesc.fields) {
    const n = uses.get(f.name);
    if (n === 0) err(f.linear ? 'E_UPGRADE_LINEAR_FIELD_LOST' : 'E_UPGRADE_FIELD_UNDISPOSED', f.name);
    if (n > 1 && f.linear) err('E_UPGRADE_STATE_DUPLICATED', f.name);
  }
  return { ok: errors.length === 0, errors };
}

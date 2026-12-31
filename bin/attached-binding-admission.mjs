// Fixed corpus adapter: no empty/partial registry or unrelated source path.
export function validateAttachedContract(contract) {
  const ids = ['fixed-read','fixed-write','fixed-readonly-reject','let-readonly-reject',
    'let-mutable','fixed-mutable-copy','fixed-readonly-copy','fixed-replace-reject',
    'let-replace-gap','let-mut-replace-gap'];
  if (!contract || contract.schema !== 'attached-binding-attoc-v1' ||
      typeof contract.candidate_head !== 'string' || !/^[a-f0-9]{40}$/.test(contract.candidate_head) ||
      !Array.isArray(contract.required_cases) || contract.required_cases.length !== ids.length)
    throw Error('invalid attached-binding contract');
  const oracles = new Map([["fixed-read",42],["fixed-write",42],["fixed-readonly-reject","E_BORROW_MUT_REQUIRED"],["let-readonly-reject","E_BORROW_MUT_REQUIRED"],["let-mutable",42],["fixed-mutable-copy",4241],["fixed-readonly-copy","E_BORROW_MUT_REQUIRED"],["fixed-replace-reject","E_IMMUTABLE"],["let-replace-gap",42],["let-mut-replace-gap",42]]);
  const expected = new Set(ids);
  for (const c of contract.required_cases) {
    if (!c || !expected.delete(c.id) ||
        c.path !== 'fixtures/attached-binding-permissions-v1/' + c.id + '.atto' ||
        typeof c.source_blob !== 'string' || !/^[a-f0-9]{40}$/.test(c.source_blob))
      throw Error('invalid attached-binding case identity');
    if (c.kind === 'pass') {
      if (!Number.isSafeInteger(c.expected_exit) || c.expected_exit !== oracles.get(c.id) || 'expected_error' in c)
        throw Error('invalid guest oracle');
    } else if (c.kind === 'fail') {
      if (typeof c.expected_error !== 'string' || !/^E_[A-Z0-9_]+$/.test(c.expected_error) || c.expected_error !== oracles.get(c.id) || 'expected_exit' in c)
        throw Error('invalid reject oracle');
    } else throw Error('unknown attached-binding case kind');
  }
  if (expected.size) throw Error('missing attached-binding case');
}

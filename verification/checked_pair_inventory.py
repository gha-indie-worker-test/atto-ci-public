"""Closed checked-call projection inventories; not compiler attestation."""
import itertools
import re

PROFILES = {
    2: ('net', 'cranelift'),
    4: ('net', 'cranelift', 'rs', 'java'),
    6: ('net', 'cranelift', 'rs', 'java', 'llvm', 'js'),
    7: ('net', 'cranelift', 'rs', 'java', 'llvm', 'js', 'forge'),
}


def qualify_inventory(count, expected, graphs, receipts):
    """Return canonical pair identities, only for the exact selected profile.

    Graphs must already be decoded and source-bound by the producer adapters.
    Digests identify the supplied reports, not their origin or correctness.
    """
    if type(count) is not int or count not in PROFILES:
        raise ValueError('unsupported producer profile')
    names = PROFILES[count]
    if set(graphs) != set(names) or set(receipts) != set(names):
        raise ValueError('incomplete or unexpected producer inventory')
    for name in names:
        if graphs[name] != expected:
            raise ValueError('independent expected graph mismatch: ' + name)
        digest = receipts[name]
        if type(digest) is not str or re.fullmatch('[0-9a-f]{64}', digest) is None:
            raise ValueError('invalid report digest: ' + name)
    pairs = tuple(itertools.combinations(names, 2))
    for left, right in pairs:
        if graphs[left] != graphs[right]:
            raise ValueError('pair mismatch')
    return pairs

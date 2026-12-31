"""Deterministic positional partial applications for every proper mask, arity 2..6."""
from hashlib import sha256


def programs():
    for n in range(2, 7):
        inputs = range(1, n + 1)
        params = ', '.join(f'int x{i}' for i in inputs)
        # Rearrangement inequality: any nonidentity permutation lowers this result.
        expr = ' + '.join(f'{i} * x{i}' for i in inputs)
        expected = n * (n + 1) * (2 * n + 1) // 6
        for mask in range(1, (1 << n) - 1):
            holes = [i for i in inputs if mask & (1 << (i - 1))]
            args = ', '.join(map(str, holes))
            for label, token in [('scope', '::'), ('dollar', '$')]:
                slots = ', '.join(token if i in holes else str(i) for i in inputs)
                source = (f'fnc weighted({params}): int {{ return {expr}; }}\n'
                          'pub fnc main(): int {\n'
                          f'  const stage = weighted::partial {slots};\n'
                          '  const f = stage::ref;\n'
                          f'  return f({args});\n}}\n').encode()
                yield dict(id=f'mask-{label}-{n}-{mask}', exit=expected,
                           sha256=sha256(source).hexdigest()), source

"""Repeated private unary calls with integer results and nonescaping receivers."""
from hashlib import sha256


def programs():
    targets = [
        ('bare', '', 'inc', lambda x: x + 1),
        ('explicit', '', 'inc::ref', lambda x: x + 1),
        ('partial', 'const x = 5; const minus = sub::partial ::, x;', 'minus::ref', lambda x: x - 5),
        ('bound', 'const ops = new Ops();', 'ops.reflect::ref', lambda x: 30 - x),
    ]
    bodies = [
        ('nested', 'f(f(x))', lambda f, x: f(f(x))),
        ('siblings', 'f(x) + f(x + 1)', lambda f, x: f(x) + f(x + 1)),
        ('order', '10 + f(x + 2) - f(x)', lambda f, x: 10 + f(x + 2) - f(x)),
        ('mixed', '2 * f(x) + x', lambda f, x: 2 * f(x) + x),
    ]
    for label, setup, target, fn in targets:
        for shape, expr, evaluate in bodies:
            for n in (11, 13, 17):
                source = ('type Unary = (int). => int;\n'
                          'fnc inc(int x): int { return x + 1; }\n'
                          'fnc sub(int a, int b): int { return a - b; }\n'
                          + ('define class Ops as pub reflect(int x): int { return 30 - x; } end\n'
                             if label == 'bound' else '') +
                          'fnc run(f: Unary, x: int): int { return ' + expr + '; }\n'
                          'pub fnc main(): int { ' + setup +
                          f' return run({target}, sub({n+3}, 3)); }}\n').encode()
                yield dict(id=f'unary-{label}-{shape}-{n}', exit=evaluate(fn, n),
                           sha256=sha256(source).hexdigest()), source

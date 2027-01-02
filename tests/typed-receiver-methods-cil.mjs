// routine, void functions and methods declared outside their class, in --typed-scalar-v1.
// Usage: node tests/typed-receiver-methods-cil.mjs COMPILER_DIR HOST_DIR, as for scripts/run-guest-main.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {availableParallelism, tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const runner = fileURLToPath(new URL('../scripts/run-guest-main.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'typed-receiver-'));
const X = 'define class X as end ';
const main = body => ` pub fnc main(): int { ${body} }`;
const overflow = '9223372036854775807 + 1';
const f = X + 'pub mtd (X self) f(int a): int { return a; }';

const returns42 = {
  'arrow result': 'fnc f(int a) -> int { return a; }' + main('return f(42);'),
  'routine': 'pub routine f(a: int): int { return a; }' + main('return f(42);'),
  'routine main': 'pub routine main(): int { return 42; }',
  'void without return': 'fnc hi(int a, bool b): void {}' + main('hi(1, true); return 42;'),
  'void with return': 'fnc hi(): void { return; }' + main('hi(); return 42;'),
  'void returns on one path': `fnc hi(bool b): void { if b { return; } boom(); } fnc boom(): int { return ${overflow}; }` + main('hi(true); return 42;'),
  'void returns on both paths': 'fnc hi(bool b): void { if b { return; } else { return; } }' + main('hi(true); hi(false); return 42;'),
  'void with a local': 'fnc hi(int a): void { const int b = a + 1; same(b); } fnc same(int a): void {}' + main('hi(1); return 42;'),
  'call in a branch': 'fnc hi(): void {}' + main('if true { hi(); } else { hi(); } if true then hi(); hi(); fi if false do hi(); else do hi(); fi return 42;'),
  'ignored value': 'fnc f(int a): int { return a; } fnc g(): bool { return true; }' + main('f(1); g(); return f(42);'),
  'method called before it is declared': X + main('val x = new X(); return x.f(42);') + ' pub mtd (X self) f(int a): int { return a; }',
  'class after its methods': 'pub mtd (X self) f(int a): int { return a; }' + main('val x = new X(); return x.f(42);') + ' define pub class X as end',
  'call on a new instance': f + main('new X().f(1); return new X().f(42);'),
  'self calls a private method': X + 'mtd (X self) g(): int { return 41; } pub mtd (X self) f(): int { self.h(); return self.g() + 1; } mtd (X self) h(): void {}' + main('val x = new X(); return x.f();'),
  'same name, different number of parameters': X + 'pub mtd (X self) f(int a): int { return a; } pub mtd (X self) f(int a, int b): int { return a - b; }' + main('val x = new X(); return x.f(x.f(50), x.f(8));'),
  'function and two classes share a name': X + 'pub define class Y as end fnc f(): int { return 2; } pub mtd (X self) f(): int { return 10; } pub mtd (Y self) f(): int { return 30; }' + main('val x = new X(); val y = new Y(); return f() + x.f() + y.f();'),
  'method in an expression': f + main('val x = new X(); const int n = x.f(1); if x.f(n) eq 1 { return if true then x.f(42) else 0 fi; } return 0;'),
};
for (const receiver of ['X self', 'self: X', 'X', 'X _'])
  returns42[`receiver (${receiver})`] = X + `pub mtd (${receiver}) f(int a): int { return a; }` + main('val x = new X(); return x.f(42);');
for (const kind of ['val', 'let', 'const']) for (const local of ['x', 'X x', 'x: X'])
  returns42[`${kind} ${local}`] = f + main(`${kind} ${local} = new X(); return x.f(42);`);

// The guest compiles, then stops on the overflow instead of reaching `return 42`.
const traps = {
  'in a void callee': `fnc f(int a): int { return a + 1; } fnc hi(int a): void { f(a); }` + main('hi(9223372036854775807); return 42;'),
  'in an argument': 'fnc hi(int a): void {}' + main(`hi(${overflow}); return 42;`),
  'in an ignored value': `fnc f(): int { return ${overflow}; }` + main('f(); return 42;'),
  'in a method': X + `pub mtd (X self) hi(): void { new X().f(${overflow}); } mtd (X self) f(int a): void {}` + main('val x = new X(); x.hi(); return 42;'),
};

const rejected = [
  ['fnc hi(): void {}' + main('return hi();'), 'E_RETURN_TYPE'],
  ['fnc hi(): void {}' + main('const int a = hi(); return 42;'), 'E_TYPE'],
  ['fnc hi(): void {}' + main('return hi() + 1;'), 'E_TYPE'],
  ['fnc hi(): void {} fnc f(int a): int { return a; }' + main('return f(hi());'), 'E_TYPE'],
  ['fnc hi(): void {}' + main('if hi() eq hi() { return 1; } return 42;'), 'E_TYPE'],
  ['fnc hi(): void {}' + main('return if true then hi() else hi() fi;'), 'E_TYPE'],
  ['fnc hi(): void { return 1; }' + main('return 42;'), 'E_RETURN_TYPE'],
  ['fnc hi(): void {} fnc go(): void { return hi(); }' + main('return 42;'), 'E_RETURN_TYPE'],
  ['fnc hi(): void { return; hi(); }' + main('return 42;'), 'E_PARSE'],
  ['fnc f(): int { return; }' + main('return 42;'), 'E_'],
  ['fnc f(): int { }' + main('return 42;'), 'E_PARSE: function requires a return on every path'],
  ['fnc hi(void a): void {}' + main('return 42;'), 'E_TYPE'],
  ['fnc hi(): void { hi(); }' + main('hi(); return 42;'), 'E_CYCLE'],
  ['routine hi(): void { go(); } routine go(): void { hi(); }' + main('hi(); return 42;'), 'E_CYCLE'],
  ['pub fnc main(): void {}', 'E_ENTRY'],
  ['fnc hi(int a): void {}' + main('hi(true); return 42;'), 'E_TYPE'],
  ['fnc hi(int a): void {}' + main('hi(); return 42;'), 'E_ARITY'],
  ['fnc hi(): void {}' + main('hi() return 42;'), 'E_PARSE'],
  [main('hi(); return 42;'), 'E_SYMBOL'],
  ['fnc hi(int a, bool b): void {} routine hi(a: int, b: bool): void {}' + main('return 42;'), 'E_DUP_FUNCTION'],
  [f + 'pub mtd (self: X) f(b: int): int { return b; }' + main('return 42;'), 'E_DUP_FUNCTION: duplicate declaration of X.f/1'],
  [X + X + main('return 42;'), 'E_DUPLICATE'],
  ['denote type X = int; ' + X + main('return 42;'), 'E_DUPLICATE'],
  [X + 'mtd (X self) f(): int { return 42; }' + main('val x = new X(); return x.f();'), 'E_METHOD_PRIVATE'],
  [X + 'define class Y as end mtd (X self) f(): int { return 42; } pub mtd (Y self) g(): int { return new X().f(); }' + main('return new Y().g();'), 'E_METHOD_PRIVATE'],
  [f + main('val x = new X(); return x;'), 'E_RECEIVER_VALUE'],
  [f + main('val x = new X(); return x.f;'), 'E_PARSE'],
  [f + main('val x = new X(); return x.g(1);'), 'E_SYMBOL'],
  [f + main('val x = new X(); return x.f();'), 'E_SYMBOL'],
  [f + main('return f(42);'), 'E_SYMBOL'],
  [f + main('return y.f(42);'), 'E_'],
  [f + main('val x = new Y(); return 42;'), 'E_RECEIVER_TYPE'],
  [f + main('val x = new X(1); return 42;'), 'E_ARITY'],
  [f + 'define class Y as end' + main('val Y x = new X(); return 42;'), 'E_TYPE'],
  [f + main('val x: int = new X(); return 42;'), 'E_RECEIVER_TYPE'],
  [f + main('val x = new X(); val x = new X(); return 42;'), 'E_DUP_LOCAL'],
  [f + main('const int x = 1; val x = new X(); return 42;'), 'E_DUP_LOCAL'],
  [f + main('val x = new X(); const int x = 1; return 42;'), 'E_DUP_LOCAL'],
  [f + main('val x = new X(); return if true then const int x = 1; x else 0 fi;'), 'E_DUP_LOCAL'],
  [f + 'fnc g(int x): int { val x = new X(); return 1; }' + main('return 42;'), 'E_DUP_LOCAL'],
  [f + 'fnc g(): int { val x = new X(); return 1; } fnc h(): int { return x.f(1); }' + main('return 42;'), 'E_'],
  [X + 'pub mtd (X) f(): int { return self.f(); }' + main('return 42;'), 'E_'],
  [X + 'pub mtd (X self) f(int self): int { return 1; }' + main('return 42;'), 'E_DUP_PARAM'],
  [X + 'pub mtd (mut X self) f(): void {}' + main('return 42;'), 'E_RECEIVER_MUT'],
  [X + 'pub mtd (X mut self) f(): void {}' + main('return 42;'), 'E_RECEIVER_MUT'],
  ['pub mtd (X self) f(): void {}' + main('return 42;'), 'E_RECEIVER_TYPE'],
  ['define class X as let int a = 1; end' + main('return 42;'), 'E_RECEIVER_FIELDS'],
  ['fnc print(int a): void {}' + main('print("a // b"); return 42;'), 'E_UNSUPPORTED_TYPE'],
];
// A file cut off anywhere is refused, never a crash.
const whole = X + 'pub mtd (X self) f(a: int): void { return; }' + main('val x: X = new X(); x.f(1); new X().f(2); return 42;');
const tokens = whole.match(/\w+|[^\w\s]/g);
for (let count = 1; count < tokens.length; count++) rejected.push([tokens.slice(0, count).join(' '), 'E_']);

let next = 0;
const run = source => new Promise((done, fail) => {
  const file = join(dir, `case${next++}.atto`);
  writeFileSync(file, source);
  const child = spawn(process.execPath, [runner, process.argv[2], process.argv[3], file]);
  let stderr = '';
  child.stderr.on('data', data => stderr += data);
  child.on('error', fail).on('close', status => done({status, stderr}));
});
const cases = [
  ...Object.entries(returns42).map(([id, source]) => [source, r => assert.equal(r.status, 42, `${id}: ${r.stderr}`)]),
  ...Object.entries(traps).map(([id, source]) => [source, r => assert.match(r.stderr, /OverflowException/, id)]),
  ...rejected.map(([source, code]) => [source, r => {
    assert.equal(r.status, 1, `${source}\n${r.status} ${r.stderr}`);
    assert.ok(r.stderr.startsWith(code), `${source}\nexpected ${code}, got ${r.stderr}`);
  }]),
];
const failures = [];
try {
  const queue = cases.values();
  await Promise.all(Array.from({length: Math.min(8, availableParallelism())}, async () => {
    for (const [source, check] of queue)
      try { check(await run(source)); } catch (error) { failures.push(error.message); }
  }));
} finally {
  rmSync(dir, {recursive: true, force: true});
}
for (const failure of failures) console.error(`FAIL ${failure}`);
console.log(JSON.stringify({run: Object.keys(returns42).length, trap: Object.keys(traps).length, rejected: rejected.length, failed: failures.length}));
process.exitCode = failures.length ? 1 : 0;

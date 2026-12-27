import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const MAX = (1n << 63n) - 1n;
const data = JSON.parse(fs.readFileSync(new URL('../contracts/time-series-bounds-v1.json', import.meta.url), 'utf8'));
const extent = (o,p,n) => o >= 0n && p > 0n && n >= 0n && (n === 0n || n-1n <= (MAX-o)/p);
const window = (a,b,t) => a >= 0n && b > a && t >= a && t < b;
const ring = (c,h,d) => {
  if (c <= 0n || h < 0n || h >= c || d < 0n || d >= c) return null;
  const remaining = c-h;
  return d >= remaining ? d-remaining : h+d;
};
const ops = {extent,window,ring};
const encode = v => typeof v === 'bigint' ? String(v) : v;

test('registry is fail-closed and Mini is excluded, not falsely passed', () => {
  assert.equal(data.status,'TARGET_NOT_GUEST_EXECUTED');
  assert.equal(new Set(data.cases.map(c=>c.id)).size,data.cases.length);
  assert.deepEqual(Object.keys(data.backendResults).sort(), [...data.requiredBackends].sort());
  assert.ok(data.requiredBackends.length > 0);
  for (const status of Object.values(data.backendResults)) assert.equal(status,'NOT_EXECUTED');
  assert.equal(data.mini.fullSuite,'NOT_APPLICABLE');
  assert.equal(data.mini.exclusionEvidence,'NOT_EXECUTED');
});
test('exact boundary vectors (host model only)', () => {
  for (const c of data.cases) {
    assert.ok(Object.hasOwn(ops,c.op),c.id);
    assert.equal(encode(ops[c.op](...c.args.map(BigInt))), c.expected,c.id);
  }
});
test('bounded exhaustive ring index vs mathematical modulo', () => {
  for(let c=1n;c<=32n;c++) for(let h=-1n;h<=c;h++) for(let d=-1n;d<=c;d++){
    const valid=h>=0n&&h<c&&d>=0n&&d<c;
    assert.equal(ring(c,h,d),valid?(h+d)%c:null);
  }
});
test('extent guard vs unbounded mathematical endpoint at signed-i64 limits', () => {
  const x=[-1n,0n,1n,2n,3n,MAX/2n,MAX-2n,MAX-1n,MAX];
  for (const o of x) for(const p of x) for(const n of x) {
    const expected=o>=0n&&p>0n&&n>=0n&&(n===0n||o+(n-1n)*p<=MAX);
    assert.equal(extent(o,p,n),expected);
  }
});
test('bounded window membership exactly matches half-open interval',()=>{
  for(let a=-1n;a<=8n;a++) for(let b=-1n;b<=8n;b++) for(let t=-1n;t<=8n;t++){
    const members=[];
    if(a>=0n)for(let q=a;q<b;q++)members.push(q);
    assert.equal(window(a,b,t),members.includes(t));
  }
});

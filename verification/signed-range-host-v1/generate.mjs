// Deterministic corpus. BigInt comparisons are the independent signed oracle.
const min = -(1n << 63n), max = (1n << 63n) - 1n;
const values = [min, min+1n, min+2n, -(1n<<62n), -65536n, -2n, -1n, 0n, 1n, 2n, 65535n, 65536n, 1n<<62n, max-2n, max-1n, max];
const emit = (x,l,h) => console.log(`${x} ${l} ${h} ${Number(l<=x && x<=h)}`);
for (const x of values) for (const l of values) for (const h of values) emit(x,l,h);
let state = 1065n;
function next() {
  state = BigInt.asUintN(64, state ^ (state << 13n));
  state ^= state >> 7n;
  state = BigInt.asUintN(64, state ^ (state << 17n));
  return BigInt.asIntN(64, state);
}
for (let i=0; i<10000; i++) emit(next(),next(),next());

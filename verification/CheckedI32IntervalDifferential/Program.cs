using Atto.Cil.Compiler;
using Bounds = Atto.Cil.Compiler.CheckedI32Interval.Bounds;

string[] ops = ["<", "<=", ">", ">=", "eq", "neq"];
static bool Holds(long x, long k, string op) => op switch
{
    "<" => x < k, "<=" => x <= k, ">" => x > k, ">=" => x >= k,
    "eq" => x == k, "neq" => x != k, _ => throw new Exception("oracle predicate")
};
static void Require(bool condition)
{
    if (!condition) throw new Exception("interval differential mismatch");
}
static bool Contains(Bounds? r, long x) =>
    r is Bounds b && b.Lo <= x && x <= b.Hi;
long configs = 0, points = 0, selected = 0, bottom = 0, conservative = 0;
for (long lo = -4; lo <= 4; lo++)
for (long hi = lo; hi <= 4; hi++)
for (long k = -5; k <= 5; k++)
for (long j = -5; j <= 5; j++)
foreach (string p in ops)
foreach (string q in ops)
{
    Bounds? r = CheckedI32Interval.Restrict(new(lo, hi), p, k);
    if (r is Bounds first) r = CheckedI32Interval.Restrict(first, q, j);
    long concrete = 0;
    for (long x = lo; x <= hi; x++)
    {
        points++;
        bool inside = Contains(r, x);
        if (Holds(x, k, p) && Holds(x, j, q))
        {
            selected++;
            concrete++;
            Require(inside);
        }
        else if (inside) conservative++;
    }
    if (r is Bounds live) Require(lo <= live.Lo && live.Lo <= live.Hi && live.Hi <= hi);
    else { Require(concrete == 0); bottom++; }
    configs++;
}
Require((configs, points, selected, bottom, conservative) == (196020L, 718740L, 179685L, 121735L, 5152L));
Console.WriteLine($"NET_I32_INTERVAL_COMPOSITION_PASS configurations={configs} points={points} selected={selected} bottom={bottom} conservative={conservative}");

long[][] domains = [[-4,-3,-2,-1,0,1,2,3,4], [int.MinValue,(long)int.MinValue+1,-46341,-1,0,1,46341,(long)int.MaxValue-1,int.MaxValue]];
long cartesian = 0;
foreach (long[] values in domains)
for (int i = 0; i < values.Length; i++)
for (int j = i; j < values.Length; j++)
for (int k = 0; k < values.Length; k++)
for (int l = k; l < values.Length; l++)
foreach (string op in ops)
{
    bool expected = false;
    for (int x = i; x <= j; x++)
    for (int y = k; y <= l; y++)
        if (Holds(values[x], values[y], op)) expected = true;
    Require(CheckedI32Interval.Possible(op, new(values[i], values[j]), new(values[k], values[l])) == expected);
    cartesian++;
}
Require(cartesian == 24300);
Console.WriteLine($"NET_I32_CARTESIAN_FEASIBILITY_PASS configurations={cartesian}");

var states = new List<Bounds?> { null };
for (long lo = -4; lo <= 4; lo++)
for (long hi = lo; hi <= 4; hi++) states.Add(new Bounds(lo, hi));
static bool Sub(Bounds? a, Bounds? b) =>
    a is null || b is Bounds live && live.Lo <= a.Value.Lo && a.Value.Hi <= live.Hi;
long joins = 0;
foreach (Bounds? a in states)
foreach (Bounds? b in states)
foreach (Bounds? c in states)
{
    var ab = CheckedI32Interval.Join(a,b);
    Require(ab == CheckedI32Interval.Join(b,a));
    Require(CheckedI32Interval.Join(a,a) == a);
    Require(CheckedI32Interval.Join(a,null) == a);
    Require(Sub(a,ab) && Sub(b,ab));
    if (Sub(a,c) && Sub(b,c)) Require(Sub(ab,c));
    Require(CheckedI32Interval.Join(ab,c) == CheckedI32Interval.Join(a,CheckedI32Interval.Join(b,c)));
    long? min = null, max = null;
    for (long x = -4; x <= 4; x++)
        if (Contains(a,x) || Contains(b,x)) { min ??= x; max = x; }
    Bounds? expected = min.HasValue && max.HasValue ? new Bounds(min.Value,max.Value) : null;
    Require(ab == expected);
    joins++;
}
Require(joins == 97336);
Console.WriteLine($"NET_I32_JOIN_LATTICE_PASS configurations={joins}");

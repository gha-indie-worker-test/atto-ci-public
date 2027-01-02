using Ores.Net.Runtime;
using System;

static void Check(PhaseLockedRelease? actual, PhaseLockedRelease? expected)
{
    if (actual != expected) throw new Exception($"Mismatch {actual} != {expected}");
}

int count = 0;
for (long p = 1; p <= 16; p++)
for (long last = 0; last <= 24; last++)
for (long e = 0; e <= 256; e++)
{
    long index = last + 1, release = index * p;
    while (release + p <= e) { index++; release += p; }
    Check(PhaseLockedReleasePolicy.Next(p, last, e),
        new PhaseLockedRelease(index, Math.Max(0, release - e), index - last - 1));
    count++;
}
if (count != 102800) throw new Exception("Enumeration census mismatch");
Console.WriteLine($"PHASE_LOCKED_RELEASE_ENUM_PASS cases={count}");
long m = long.MaxValue;
long[] values = [long.MinValue, -1, 0, 1, 2, 3, m / 2, m / 2 + 1, m - 2, m - 1, m];
count = 0;
foreach (long p in values)
foreach (long l in values)
foreach (long e in values)
{
    PhaseLockedRelease? expected = null;
    if (p > 0 && l >= 0 && e >= 0)
    {
        Int128 next = (Int128)l + 1;
        Int128 due = (Int128)e / p;
        Int128 index = next > due ? next : due;
        Int128 release = index * p;
        if (index < m && release <= m)
            expected = new PhaseLockedRelease((long)index, release > e ? (long)(release - e) : 0, (long)(index - next));
    }
    Check(PhaseLockedReleasePolicy.Next(p, l, e), expected);
    count++;
}
if (count != 1331) throw new Exception("Boundary census mismatch");
Check(PhaseLockedReleasePolicy.Next(1, 0, m), null);
Check(PhaseLockedReleasePolicy.Next(m, 1, 0), null);
Check(PhaseLockedReleasePolicy.Next(m, 0, 0), new PhaseLockedRelease(1, m, 0));
Console.WriteLine($"PHASE_LOCKED_RELEASE_BOUNDARY_PASS cases={count}");

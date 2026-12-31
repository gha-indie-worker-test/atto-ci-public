using System.Numerics;
using Atto.Interop.Fixture;
long[] domain = [long.MinValue, long.MinValue / 3 - 1, long.MinValue / 3, -42, -1, 0, 1, 7, 42, long.MaxValue / 3, long.MaxValue / 3 + 1, long.MaxValue];
int ok = 0, overflow = 0;
foreach (long a in domain)
foreach (long b in domain)
{
    BigInteger product = (BigInteger)a * 3;
    BigInteger sum = product + b;
    bool valid = product >= long.MinValue && product <= long.MaxValue &&
                 sum >= long.MinValue && sum <= long.MaxValue;
    try
    {
        long actual = ForeignMath.Combine(a,b);
        if (!valid || actual != (long)sum) throw new Exception("mismatch");
        ok++;
    }
    catch (OverflowException) { if (valid) throw; overflow++; }
}
if (ForeignMath.Combine(11,9) != 42 || ok != 82 || overflow != 62) throw new Exception("fixture census mismatch");
Console.WriteLine($"FOREIGN_DOTNET_REFERENCE_PASS valid={ok} overflow={overflow} total={ok+overflow}");

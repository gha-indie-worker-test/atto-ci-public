using System;
using System.Globalization;

internal static class Program
{
    private static long Parse(string s) => long.Parse(s, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);
    private static void Main()
    {
        int n = 0, m1 = 0, m2 = 0, m3 = 0;
        string? line;
        while ((line = Console.ReadLine()) != null)
        {
            var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (f.Length != 4) throw new FormatException("row width");
            long x = Parse(f[0]), l = Parse(f[1]), h = Parse(f[2]);
            bool e = f[3] switch { "0" => false, "1" => true, _ => throw new FormatException("oracle bit") };
            ulong ux = unchecked((ulong)x), ul = unchecked((ulong)l), uh = unchecked((ulong)h);
            ulong d = unchecked(ux - ul), s = unchecked(uh - ul), sign = 1UL << 63;
            if ((l <= h && d <= s) != e || ((ul ^ sign) <= (ux ^ sign) && (ux ^ sign) <= (uh ^ sign)) != e)
                throw new InvalidOperationException($"case {n}");
            if ((d <= s) != e) m1++;
            if ((l <= h && d < s) != e) m2++;
            if ((ul <= ux && ux <= uh) != e) m3++;
            n++;
        }
        Console.WriteLine($"cases={n} mutation_missing_guard={m1} mutation_exclusive={m2} mutation_unsigned={m3}");
        if ((n, m1, m2, m3) != (14096, 4717, 136, 3732)) throw new InvalidOperationException("inventory mismatch");
    }
}

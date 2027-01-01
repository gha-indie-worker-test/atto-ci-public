using System;

namespace Atto.Cil.Compiler;

// Compiler-host primitive only. No guest admission or runtime capability.
internal static class LifetimeRegionsV1
{
    internal static ulong[]? Solve(int points, ReadOnlySpan<ulong> required,
        ReadOnlySpan<ulong> allowed, ReadOnlySpan<(int Longer, int Shorter)> edges)
    {
        int n = required.Length;
        if (points < 1 || points > 64 || n < 1 || n > 64 ||
            allowed.Length != n || edges.Length > 4096)
            throw new ArgumentException("E_LIFETIME_REGION_INPUT");
        ulong mask = ulong.MaxValue >> (64 - points);
        for (int i = 0; i < n; i++)
            if (((required[i] | allowed[i]) & ~mask) != 0)
                throw new ArgumentException("E_LIFETIME_REGION_INPUT");
        foreach (var (a,b) in edges)
            if (a < 0 || b < 0 || a >= n || b >= n)
                throw new ArgumentException("E_LIFETIME_REGION_INPUT");
        ulong[] regions = required.ToArray();
        for (int i = 0; i < n; i++)
            if ((regions[i] & ~allowed[i]) != 0) return null;
        for (int pass = 0; pass < n; pass++)
        {
            bool changed = false;
            foreach (var (a,b) in edges)
            {
                ulong next = regions[a] | regions[b];
                if (next == regions[a]) continue;
                if ((next & ~allowed[a]) != 0) return null;
                regions[a] = next;
                changed = true;
            }
            if (!changed) return regions;
        }
        throw new InvalidOperationException("E_LIFETIME_REGION_NONCONVERGENT");
    }
}

namespace Ores.Net.Runtime;

// Pure host arithmetic, not timer registration or guest scheduler admission.
public readonly record struct PhaseLockedRelease(long Index, long DelayNs, long Skipped);

public static class PhaseLockedReleasePolicy
{
    public static PhaseLockedRelease? Next(long period, long last, long elapsed)
    {
        if (period <= 0 || last < 0 || last == long.MaxValue || elapsed < 0)
            return null;
        long next = last + 1;
        long index = System.Math.Max(next, elapsed / period);
        if (index == long.MaxValue || index > long.MaxValue / period)
            return null;
        long release = index * period;
        return new PhaseLockedRelease(index, release > elapsed ? release - elapsed : 0, index - next);
    }
}

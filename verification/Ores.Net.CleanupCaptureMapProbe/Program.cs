using System;

internal static class Program
{
    private static long comparisons;
    private static void Require(bool ok) { if (!ok) throw new Exception("cleanup ordinal mismatch"); }
    private static void Verify(int capacity, ulong mask)
    {
        int n = 0;
        bool hole = false, valid = capacity >= 0 && capacity <= 64;
        for (int bit = 0; bit < 64; ++bit)
        {
            if (((mask >> bit) & 1UL) != 0)
            {
                if (hole || bit >= capacity) valid = false;
                ++n;
            }
            else hole = true;
        }
        Require(CleanupCaptureMap.Valid(capacity, mask) == valid);
        Require(CleanupCaptureMap.NextInit(capacity, mask) == (valid && n < capacity ? n : -1));
        Require(CleanupCaptureMap.NextDrop(capacity, mask) == (valid ? n - 1 : -1));
        Require(CleanupCaptureMap.Complete(capacity, mask) == (valid && n == capacity));
        ++comparisons;
    }
    private static void Main()
    {
        for (int cap = 0; cap <= 16; ++cap)
            for (ulong mask = 0; mask < 65536; ++mask) Verify(cap, mask);
        for (int cap = 0; cap <= 64; ++cap)
        {
            ulong mask = 0;
            for (int k = 0; k <= cap; ++k)
            {
                ulong prefix = 0;
                Require(CleanupCaptureMap.TryPrefix(k, ref prefix) && prefix == mask);
                Verify(cap, mask);
                for (int bit = 0; bit < 64; ++bit) Verify(cap, mask ^ (1UL << bit));
                if (k < cap) mask |= 1UL << k;
            }
        }
        foreach (int cap in new[] {-1, 65, int.MinValue, int.MaxValue})
        {
            Verify(cap, 0); Verify(cap, ulong.MaxValue);
            ulong unchanged = 42;
            Require(!CleanupCaptureMap.TryPrefix(cap, ref unchanged) && unchanged == 42);
        }
        Require(comparisons == 1253545);
        Console.WriteLine($"CLEANUP_CAPTURE_MAP_PARITY comparisons={comparisons} invalid_count_controls=4");
    }
}

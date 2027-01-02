using System;
using System.Collections.Generic;
using System.Linq;
using Actual = Ores.Net.Compiler;
using Measured = Atto.Verification.Measured;
using Mutant = Atto.Verification.Mutant;

internal static class Probe
{
    private sealed record Node(int Bits, int?[] Calls);
    private static long graphs, rows, scans;
    private static int maxScans, maxVisits;
    private static int Mask(bool s, bool p, bool u) => (s ? 1 : 0) | (p ? 2 : 0) | (u ? 4 : 0);
    private static void Require(bool ok, string message)
    { if (!ok) throw new InvalidOperationException(message); }
    private static int Oracle(Node[] g, int root)
    {
        int bits = 0;
        var stack = new Stack<int>();
        var seen = new bool[g.Length];
        stack.Push(root);
        while (stack.TryPop(out int i))
        {
            if (seen[i]) continue;
            seen[i] = true;
            bits |= g[i].Bits;
            foreach (var e in g[i].Calls)
                if (e is int j) stack.Push(j); else bits |= 4;
        }
        return bits;
    }
    private static void Verify(Node[] g)
    {
        var a = Actual.RuntimeParkingGraph.Infer(g.Select(n => new Actual.RuntimeParkingGraph.Callable(
            new Actual.RuntimeParkingEffects((n.Bits & 1) != 0, (n.Bits & 2) != 0, (n.Bits & 4) != 0), n.Calls)).ToArray());
        var m = Measured.RuntimeParkingGraph.Infer(g.Select(n => new Measured.RuntimeParkingGraph.Callable(
            new Measured.RuntimeParkingEffects((n.Bits & 1) != 0, (n.Bits & 2) != 0, (n.Bits & 4) != 0), n.Calls)).ToArray());
        Require(a.Length == g.Length && m.Rows.Length == g.Length && m.Visits.Length == g.Length, "row count");
        var incoming = new int[g.Length];
        foreach (var n in g) foreach (var e in n.Calls) if (e is int j) incoming[j]++;
        int predicted = 0;
        for (int i = 0; i < g.Length; i++)
        {
            int expected = Oracle(g, i);
            Require(Mask(a[i].ExplicitSuspend, a[i].RuntimePark, a[i].Unresolved) == expected, "actual closure");
            Require(Mask(m.Rows[i].ExplicitSuspend, m.Rows[i].RuntimePark, m.Rows[i].Unresolved) == expected, "measured closure");
            Require(m.Visits[i] is >= 1 and <= 4, "visits");
            predicted += incoming[i] * m.Visits[i];
            maxVisits = Math.Max(maxVisits, m.Visits[i]);
        }
        Require(m.Scans == predicted && m.Scans <= 4 * incoming.Sum(), "edge scan bound");
        graphs++; rows += g.Length; scans += m.Scans; maxScans = Math.Max(maxScans, m.Scans);
    }
    public static int Main()
    {
        Verify(Array.Empty<Node>());
        for (int graph = 0; graph < 512; graph++)
        {
            var calls = Enumerable.Range(0, 3).Select(i => Enumerable.Range(0, 3)
                .Where(j => (graph & (1 << (3*i+j))) != 0).Select(j => (int?)j).ToArray()).ToArray();
            for (int seed = 0; seed < 512; seed++)
                Verify(Enumerable.Range(0, 3).Select(i => new Node((seed >> (3*i)) & 7, calls[i])).ToArray());
            for (int mask = 0; mask < 8; mask++)
                Verify(Enumerable.Range(0, 3).Select(i => new Node(0,
                    (mask & (1 << i)) != 0 ? calls[i].Append((int?)null).ToArray() : calls[i])).ToArray());
        }
        for (int shape = 0; shape < 3; shape++)
            Verify(Enumerable.Range(0, 1024).Select(i => new Node(i % 257 == 0 ? 1 << (i % 3) : 0,
                Enumerable.Range(0, 16).Select(j => shape switch {
                    0 => (int?)((i+1)%1024), 1 => 1023, _ when j==15 && i%7==0 => null,
                    _ => (i+j*67+1)%1024
                }).ToArray())).ToArray());
        bool rejected = false;
        try { Mutant.RuntimeParkingGraph.Infer(new[] {
            new Mutant.RuntimeParkingGraph.Callable(default, new int?[] {0}) }); }
        catch (InvalidOperationException e) when (e.Message == "scan bound exceeded") { rejected = true; }
        Require(rejected, "duplicate-edge mutant escaped");
        Require(graphs == 266244 && rows == 801792 && maxVisits > 1 && maxScans > 16384, "nonvacuity");
        Console.WriteLine($"NET_PARKING_RESOURCE_PASS graphs={graphs} rows={rows} scans={scans} max_scans={maxScans} max_visits={maxVisits} mutations=1");
        return 0;
    }
}

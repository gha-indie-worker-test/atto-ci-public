using Ores.Net.Runtime;
using System.Globalization;

internal static class SharedReferenceEncodingTest
{
    private static void Require(bool ok, string row)
    {
        if (!ok) throw new InvalidOperationException(row);
    }
    public static void Run(string path)
    {
        using var lines = File.ReadLines(path).GetEnumerator();
        Require(lines.MoveNext() && lines.Current == "encoding\tword\tregion_bytes\taccess_bytes\texpected\toffset_decimal", "header");
        var seen = new HashSet<string>();
        int scaled = 0, outside = 0, admitted = 0, rejected = 0;
        while (lines.MoveNext())
        {
            string row = lines.Current;
            string[] p = row.Split('\t');
            Require(p.Length == 6, row);
            Require(seen.Add(string.Join("\t", p.Take(4))), row);
            if (p[0] == "direct-byte-offset32") { outside++; continue; }
            Require(p[0] == "scaled8-plus1-ref32", row);
            long word = long.Parse(p[1], CultureInfo.InvariantCulture);
            ulong cap = ulong.Parse(p[2], CultureInfo.InvariantCulture);
            ulong width = ulong.Parse(p[3], CultureInfo.InvariantCulture);
            ulong offset = 0;
            bool ok = word >= 0 && word <= uint.MaxValue &&
                ActorSlabHeap.TryRegionOffset((uint)word, cap, width, out offset);
            Require(p[4] is "GEOMETRY_OK" or "REJECT", row);
            if (p[4] == "GEOMETRY_OK")
            {
                Require(ok && offset == ulong.Parse(p[5], CultureInfo.InvariantCulture), row);
                admitted++;
            }
            else { Require(!ok && offset == 0 && p[5] == "-", row); rejected++; }
            scaled++;
        }
        Require(seen.Count == 2496 && scaled == 1248 && outside == 1248 && admitted == 210 && rejected == 1038, "inventory");
        Console.WriteLine($"NET_SHARED_REFERENCE_ENCODING_PASS scaled={scaled} admitted={admitted} rejected={rejected} outside_direct_profile={outside}");
    }
}

using System.Numerics;
using System.Reflection;
using System.Runtime.Loader;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Ores.Net.Compiler;

/// <summary>
/// Compiles the SHARED stdlib actor-per-key shard module (atto-common-source
/// stdlib/core/shard_route.atto, vendored byte for byte) to CIL and runs it on
/// the CLR against the shared conformance vectors and a BigInteger reference.
/// JIT execution only; no NativeAOT claim.
/// </summary>
internal static class AttoStdlibShardRouteGuestTests
{
    private const string ModuleSha256 = "1d2ed40845a92754f23946cf031404d60084946f108042758368cc660a5eff73";
    private const string VectorsSha256 = "f67062a5c35f230aae42750acfcf5f264fec131d8fd160b05bab2a7ae9e926fd";

    private sealed record Case(string Digest, long Count, long Index)
    {
        /// <summary>w0..w7, w0 most significant.</summary>
        public long[] Words { get; } = Enumerable.Range(0, 8)
            .Select(i => (long)Convert.ToUInt32(Digest.Substring(8 * i, 8), 16)).ToArray();
    }

    private static string Shared(string name, string sha256)
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent) {
            var path = Path.Combine(dir.FullName, "contracts", "v1", "actor-shard", name);
            if (!File.Exists(path)) continue;
            var bytes = File.ReadAllBytes(path);
            Require(Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant() == sha256,
                name + " differs from the shared copy");
            return Encoding.UTF8.GetString(bytes);
        }
        throw new FileNotFoundException("contracts/v1/actor-shard/" + name);
    }

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("shared shard route guest: " + label);
    }

    /// <summary>
    /// The module file unchanged, imported by an entry unit and linked to CIL.
    /// Cases call the emitted methods directly, so one compile serves them all.
    /// </summary>
    private sealed class Guest : IDisposable
    {
        private readonly AssemblyLoadContext context = new("atto-shard", isCollectible: true);
        private readonly Type program;

        public Guest(string module)
        {
            var folder = Directory.CreateTempSubdirectory("atto-net-shard-").FullName;
            try {
                File.WriteAllText(Path.Combine(folder, "shard_route.atto"), module);
                var entry = Path.Combine(folder, "main.atto");
                File.WriteAllText(entry, """
                    import fnc shard_index_v1 from "./shard_route.atto";
                    pub fnc main(): int { return shard_index_v1(7, 0, 0, 0, 0, 0, 0, 0, 9); }
                    """);
                var output = Path.Combine(folder, "OresGenerated.dll");
                CilEmitter.EmitLibrary(OresSourceModuleCompiler.Compile(entry, [folder]).Module, output);
                program = context.LoadFromStream(new MemoryStream(File.ReadAllBytes(output)))
                    .GetType("Oreslang.Generated.OresProgram")!;
            }
            finally { Directory.Delete(folder, recursive: true); }
        }

        /// <summary>The import is bound and called by compiled code, not only by reflection.</summary>
        public long Main() => (long)program.GetMethod("Run", BindingFlags.Public | BindingFlags.Static)!.Invoke(null, null)!;

        /// <summary>Linked helpers are named by unit identity and local name (LinkedModuleContext).</summary>
        public T Bind<T>(string name) where T : Delegate => program
            .GetMethod("helper_m_" + Convert.ToHexString(SHA256.HashData(
                Encoding.UTF8.GetBytes("0/shard_route.atto\0" + name))).ToLowerInvariant(),
                BindingFlags.NonPublic | BindingFlags.Static)!
            .CreateDelegate<T>();

        public void Dispose() => context.Unload();
    }

    private delegate long Index(long count, long w0, long w1, long w2, long w3, long w4, long w5, long w6, long w7);

    /// <summary>0 when the guest agrees on every case, else the 1-based number of the first mismatch.</summary>
    private static int FirstMismatch(Index index, IReadOnlyList<Case> cases)
    {
        for (var i = 0; i < cases.Count; i++) {
            var w = cases[i].Words;
            if (index(cases[i].Count, w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7]) != cases[i].Index) return i + 1;
        }
        return 0;
    }

    private static long Reference(string digest, long count)
        => (long)(new BigInteger(Convert.FromHexString(digest), isUnsigned: true, isBigEndian: true) % count);

    private static List<Case> Vectors()
    {
        using var json = JsonDocument.Parse(Shared("shard-index-vectors-v1.json", VectorsSha256));
        var counts = json.RootElement.GetProperty("counts").EnumerateArray().Select(c => c.GetInt64()).ToArray();
        var cases = json.RootElement.GetProperty("vectors").EnumerateArray().SelectMany(vector => {
            var digest = vector.GetProperty("sha256").GetString()!;
            return vector.GetProperty("indices").EnumerateArray()
                .Zip(counts, (index, count) => new Case(digest, count, index.GetInt64()));
        }).ToList();
        Require(cases.Count == 156, $"156 vectors, got {cases.Count}");
        return cases;
    }

    public static void Run()
    {
        var module = Shared("shard_route.atto", ModuleSha256);
        var vectors = Vectors();
        Require(vectors.All(c => Reference(c.Digest, c.Count) == c.Index), "reference disagrees with vectors");
        using var guest = new Guest(module);
        Require(guest.Main() == 2, "compiled entry calls the imported module");
        var index = guest.Bind<Index>("shard_index_v1");
        Require(FirstMismatch(index, vectors) is var bad && bad == 0, $"vector {bad} mismatches");

        var random = new Random(0x5eed5eed);
        long[] edges = [1, 2, 255, 256, 65_536, 999_983, 1L << 30, int.MaxValue - 1L, int.MaxValue];
        var cases = Enumerable.Range(0, 500).Select(i => {
            var bytes = new byte[32];
            random.NextBytes(bytes);
            var digest = Convert.ToHexString(bytes);
            var count = i % 2 == 0 ? edges[i / 2 % edges.Length] : random.NextInt64(1, int.MaxValue);
            return new Case(digest, count, Reference(digest, count));
        }).ToList();
        Require(FirstMismatch(index, cases) is var wrong && wrong == 0, $"random case {wrong} mismatches");

        const long tooBig = 1L << 32;
        foreach (var count in new[] { 0, -1, 1L << 31, long.MinValue, long.MaxValue })
            Require(index(count, 0, 0, 0, 0, 0, 0, 0, 0) == -1, $"count {count} must be -1");
        for (var position = 0; position < 8; position++)
            foreach (var word in new[] { -1, tooBig }) {
                var w = new long[8];
                w[position] = word;
                Require(index(7, w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7]) == -1, $"w{position}={word} must be -1");
            }
        var fold = guest.Bind<Func<long, long, long, long>>("shard_index_fold_word_v1");
        foreach (var (r, w, count) in new[] { (7L, 0L, 7L), (-1, 0, 7), (0, tooBig, 7), (0, -1, 7), (0, 0, 0) })
            Require(fold(r, w, count) == -1, $"fold {r}/{w}/{count} must be -1");
        var accepts = guest.Bind<Func<long, long, bool>>("shard_placement_accepts");
        foreach (var (owner, table, expected) in new[] { (3, 3, true), (2, 3, false), (4, 3, false), (0, 0, false) })
            Require(accepts(owner, table) == expected, $"placement {owner}/{table}");

        // Control: a module that drops one digest bit per word must miss a vector.
        var broken = module.Replace("Integer.div_trunc(w, 256) & 255", "Integer.div_trunc(w, 256) & 127");
        using var control = new Guest(broken);
        Require(broken != module && FirstMismatch(control.Bind<Index>("shard_index_v1"), vectors) != 0, "a broken module must be detected");
        Console.WriteLine("PASS AttoStdlibShardRouteGuestTests vectors=156 random=500 execution=CLR_JIT");
    }
}

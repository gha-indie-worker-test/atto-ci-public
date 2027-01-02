using System.Text;
using Ores.Net.Compiler;

internal static class IncrementalDeclarationIdentityTests
{
    internal static void Run(string vectors)
    {
        static void Check(bool ok)
        {
            if (!ok) throw new Exception("Incremental declaration identity parity failed");
        }
        static string Decode(string s) => new UTF8Encoding(false, true).GetString(Convert.FromHexString(s));
        static string[] Seq(string s) => s.Length == 0 ? Array.Empty<string>() : s.Split(',').Select(Decode).ToArray();
        static void Deny(Action action)
        {
            try { action(); } catch (FormatException) { return; }
            throw new Exception("Invalid declaration identity admitted");
        }
        static byte[] Enc(string pkg = "workspace:shop", string sk = "namespace", string scope = "a.b",
            string name = "send", string[]? enclosing = null, string[]? overload = null) =>
            IncrementalDeclarationIdentity.Encode(pkg, sk, scope, enclosing ?? Array.Empty<string>(),
                "function", name, overload ?? Array.Empty<string>());
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (string line in File.ReadLines(vectors))
        {
            string[] f = line.Split('\t');
            Check(f.Length == 8);
            string actual = Convert.ToHexString(IncrementalDeclarationIdentity.Encode(
                Decode(f[0]), f[1], Decode(f[2]), Seq(f[3]), f[4], Decode(f[5]), Seq(f[6]))).ToLowerInvariant();
            Check(actual == f[7] && seen.Add(actual));
        }
        // Common-source pinned generator: 3 packages * 4 scopes * 4 enclosing * 7 kinds * 10 names * 4 overloads.
        Check(seen.Count == 13440);
        Deny(() => Enc(sk:"unknown"));
        Deny(() => Enc(scope:"a..b"));
        Deny(() => Enc(scope:"a\n"));
        Deny(() => Enc(pkg:""));
        Deny(() => Enc(name:"x\0y"));
        Deny(() => Enc(name:"\ud800"));
        Deny(() => Enc(name:string.Concat(Enumerable.Repeat("𐐀",129))));
        Deny(() => Enc(overload:new[]{""}));
        Deny(() => Enc(enclosing:Enumerable.Repeat("a",129).ToArray()));
        Deny(() => Enc(sk:"file",scope:"../a.atto"));
        Deny(() => Enc(sk:"file",scope:"/a.atto"));
        Deny(() => Enc(sk:"file",scope:"x\\a.atto"));
        Deny(() => Enc(overload:Enumerable.Repeat(new string('a',4096),128).ToArray()));
        Console.WriteLine($"NET_DECLARATION_CODEC_PASS {seen.Count} byte comparisons, 13 negative controls");

        const string source = "fnc main():int{return 42;}";
        byte[] key = StaticFactsV0Exporter.VerifiedMainDeclarationIdentity(source,"workspace:shop","src/a.atto");
        Check(key.SequenceEqual(Enc(sk:"file",scope:"src/a.atto",name:"main")));
        Check(key.SequenceEqual(StaticFactsV0Exporter.VerifiedMainDeclarationIdentity(
            "fnc main():int{return 43;}","workspace:shop","src/a.atto")));
        Check(!key.SequenceEqual(StaticFactsV0Exporter.VerifiedMainDeclarationIdentity(source,"pin:other","src/a.atto")));
        Check(!key.SequenceEqual(StaticFactsV0Exporter.VerifiedMainDeclarationIdentity(source,"workspace:shop","src/b.atto")));
        Deny(() => StaticFactsV0Exporter.VerifiedMainDeclarationIdentity("fnc main():int{return missing();}","workspace:shop","src/a.atto"));
        Deny(() => StaticFactsV0Exporter.VerifiedMainDeclarationIdentity(source,"workspace:shop","../a.atto"));
        Deny(() => StaticFactsV0Exporter.VerifiedMainDeclarationIdentity(source,"workspace:shop","src/a.txt"));
        Console.WriteLine("NET_CHECKED_MAIN_IDENTITY_PASS 7 checks");
    }
}

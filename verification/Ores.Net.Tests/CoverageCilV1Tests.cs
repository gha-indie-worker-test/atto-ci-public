using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using Ores.Net.Compiler;
using Ores.Net.Runtime;

/// <summary>
/// Sites and hits of compile-coverage-v1. The expected values come from atto-source.rs
/// (<c>attoc --coverage=full</c>) running the same sources.
/// </summary>
internal static class CoverageCilV1Tests
{
    private static void Require(bool condition, string reason)
    {
        if (!condition) throw new Exception("Coverage CIL v1 regression: " + reason);
    }

    // The guest's result (or its trap) and "key kind line:column hits" for every site.
    private static (string Result, string[] Rows) Measure(string source)
    {
        var (assembly, map) = CoverageCilV1.Compile(source, "src/p.atto", new string('0', 64));
        using var document = JsonDocument.Parse(map);
        Require(document.RootElement.GetProperty("build").GetProperty("artifact_sha256").GetString() ==
            Convert.ToHexString(SHA256.HashData(assembly)).ToLowerInvariant(), "the map names its artifact");
        var sites = document.RootElement.GetProperty("sites").EnumerateArray().ToArray();
        var before = sites.Select((_, i) => CoverageCountersV1.Read(i)).ToArray();
        var run = Assembly.Load(assembly).GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
            .GetMethod("Run")!.CreateDelegate<Func<long>>();
        string result;
        try { result = run().ToString(System.Globalization.CultureInfo.InvariantCulture); }
        catch (OverflowException) { result = "overflow"; }
        return (result, sites.Select((site, i) =>
            $"{site.GetProperty("semantic_id").GetString()!["src/p.atto::".Length..]} {site.GetProperty("kind").GetString()} " +
            $"{site.GetProperty("line").GetInt32()}:{site.GetProperty("column").GetInt32()} {CoverageCountersV1.Read(i) - before[i]}").ToArray());
    }

    private static void Expect(string source, string result, params string[] rows)
    {
        var actual = Measure(source);
        Require(actual.Result == result, $"result {actual.Result}, expected {result}");
        Require(actual.Rows.SequenceEqual(rows), "sites\n" + string.Join('\n', actual.Rows));
    }

    private static void Refuse(string source, string reason)
    {
        try { CoverageCilV1.Compile(source, "src/p.atto", new string('0', 64)); }
        catch (FormatException error) when (error.Message.StartsWith("E_COVERAGE_UNSUPPORTED", StringComparison.Ordinal))
        {
            Require(error.Message.Contains(reason, StringComparison.Ordinal), error.Message);
            return;
        }
        throw new Exception("Coverage CIL v1 regression: accepted a source with " + reason);
    }

    public static void Run()
    {
        Expect("fnc sign(n: int): int {\n  if n == 0 { return 0; } else { if (n < 0) { return 0 - 1; } }\n  return 1;\n}\nfnc total(n: int): int {\n  let int sum = 0;\n  for (let int i = 0; i < n; set i <- i + 1) {\n    if i == 2 { continue; }\n    set sum <- sum + sign(i);\n  }\n  return sum;\n}\npub fnc main(): int {\n  let int n = 0;\n  while n < 3 do\n    set n <- n + 1;\n  done\n  guard n == 3 { return 99; }\n  /* é */ do ifnot n > 5 then set n <- n + 1; fi\n  loop { break; }\n  return total(5) + n;\n}\n",
            "7",
            "main/0 function 13:9 1",
            "main/0/coverage/11 branch 19:14 0",
            "main/0/coverage/7 branch 18:3 1",
            "main/0/g1 branch 18:3 0",
            "main/0/g2 branch 19:14 1",
            "main/0/site/0 region 14:3 1",
            "main/0/site/1 region 15:3 1",
            "main/0/site/2 region 16:5 3",
            "main/0/site/3 region 18:3 1",
            "main/0/site/4 region 18:18 0",
            "main/0/site/5 region 19:14 1",
            "main/0/site/6 region 19:31 1",
            "main/0/site/7 region 20:3 1",
            "main/0/site/8 region 20:10 1",
            "main/0/site/9 region 21:3 1",
            "sign/1 function 1:5 4",
            "sign/1/coverage/7 branch 2:34 3",
            "sign/1/g0 branch 2:8 1",
            "sign/1/g1 branch 2:3 3",
            "sign/1/g2 branch 2:37 0",
            "sign/1/site/0 region 2:3 4",
            "sign/1/site/1 region 2:15 1",
            "sign/1/site/2 region 2:34 3",
            "sign/1/site/3 region 2:47 0",
            "sign/1/site/4 region 3:3 3",
            "total/1 function 5:5 1",
            "total/1/coverage/7 branch 8:5 4",
            "total/1/g1 branch 8:10 1",
            "total/1/site/0 region 6:3 1",
            "total/1/site/1 region 7:3 1",
            "total/1/site/2 region 7:8 1",
            "total/1/site/3 region 8:5 5",
            "total/1/site/4 region 8:17 1",
            "total/1/site/5 region 9:5 4",
            "total/1/site/6 region 7:30 5",
            "total/1/site/7 region 11:3 1");
        // A trap keeps the hits before it.
        Expect("fnc grow(n: int): int {\n  if n > 1 { return n * 9223372036854775807; }\n  return n;\n}\npub fnc main(): int {\n  val int a = grow(1);\n  return grow(a + 1);\n}\n",
            "overflow",
            "grow/1 function 1:5 2",
            "grow/1/coverage/4 branch 2:3 1",
            "grow/1/g0 branch 2:8 1",
            "grow/1/site/0 region 2:3 2",
            "grow/1/site/1 region 2:14 1",
            "grow/1/site/2 region 3:3 1",
            "main/0 function 5:9 1",
            "main/0/site/0 region 6:3 1",
            "main/0/site/1 region 7:3 1");
        // Refused, never approximated.
        Refuse("fnc main(): int { return match 42 over on _ as int z -> z end; }\n", "match");
        Refuse("fnc f(n: int): int { val int x = if n > 0 then 1 else 2 fi; return x; }\npub fnc main(): int { return f(1); }\n", "'if'");
    }
}

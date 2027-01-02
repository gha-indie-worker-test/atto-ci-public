using Ores.Net.Compiler;

/// <summary>
/// `Pair&lt;V&gt;` and `key := value`: which programs are accepted and refused.
/// ci/nominal-programs/pairs.atto runs them.
/// </summary>
internal static class OwnedNominalPairTests
{
    private static readonly List<string> Failures = [];

    private static string Entry(string body) => "pub fnc main(): int { " + body + " }";

    private static string Emit(string source)
    {
        try { return OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) { Failures.Add($"{error.Message} for {source}"); return ""; }
    }

    private static void Reject(string body, string code, string source = "")
    {
        source += Entry(body);
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) when (error.Message.Contains(code, StringComparison.Ordinal)) { return; }
        catch (FormatException error) { Failures.Add($"expected {code}, got {error.Message} for {source}"); return; }
        Failures.Add($"expected {code} for {source}");
    }

    internal static void Run()
    {
        // Every spelling of one pair gives the same program.
        string first = Emit(Entry("const x := 5; return x.value;"));
        foreach (string declaration in new[]
        {
            "const x = x := 5;", "const x = \"x\" := 5;", "const x = Pair.of(\"x\", 5);", "const x = Pair.of<int>(\"x\", 5);",
            "const x = Pair.of<string, int>(\"x\", 5);", "const Pair<int> x = x := 5;", "const Pair<string, int> x = x := 5;",
            "const Pair<String, int> x = x := 5;", "const x: Pair<int> = x := 5;", "val x := 5;",
        })
            if (Emit(Entry(declaration + " return x.value;")) is { Length: not 0 } code && code != first)
                Failures.Add("another program for " + declaration);
        Emit(Entry("const x = (x := 5); return x.value;"));

        // A program without pairs does not carry them along.
        if (Emit(Entry("return 5;")).Contains("Pair", StringComparison.Ordinal)) Failures.Add("pairs in a program without them");

        // The name Pair can belong to the program, and `:=` still makes a pair.
        Emit("define struct Pair as val int key; val int value; end " +
            Entry("val p = Pair{key: 1, value: 2}; const x := 5; return x.value + p.key;"));
        Emit("define class Pair<A, B> as pub val A first; pub val B second; end " +
            Entry("val p = new Pair<int, bool>(4, true); return p.first;"));
        Emit(Entry("val Pair = 5; return Pair;"));

        foreach (var (body, code) in new[]
        {
            // A pair is not its value.
            ("const x := 5; return x;", "TYPE"), ("const x := 5; const int n = x; return n;", "TYPE"),
            ("const x := 5; return x + 1;", "TYPE"), ("const Pair<bool> x = x := 5; return 0;", "TYPE"),
            ("let x := 5; set x <- 6; return 0;", "TYPE"),
            // The key is a name or a text, and the value cannot use the new name.
            ("val x = 1 := 2; return 0;", "NAME"), ("val x = 1 + a := 2; return 0;", "NAME"), ("const x := x; return 0;", "NAME"),
            ("const x : = 5; return 0;", "NAME"), ("val x = Pair.of(1, 2); return 0;", "TYPE"),
            ("const Pair<int, int> x = a := 5; return 0;", "TYPE"),
            ("const x = a := b := 5; return 0;", "E_PAIR_CHAIN"), ("const x := y := 5; return 0;", "E_PAIR_CHAIN"),
            ("const x := 5; const x := 6; return 0;", "DUPLICATE"), ("let x := 5; let x := 6; return 0;", "DUPLICATE"),
            ("let x := 5; x.value = 6; return 0;", "MUTABILITY"), ("let x := 5; x.key = \"y\"; return 0;", "MUTABILITY"),
            ("val x = Pair.of(\"a\"); return 0;", "GENERIC"), ("val x = Pair.of(\"a\", 1, 2); return 0;", "CALL"),
            // A local of that name hides the type.
            ("val Pair = 42; val p = Pair.of(\"a\", 5); return 0;", "NET_NOMINAL_"),
            // The value moves into the pair.
            ("let Array<int> items = [1]; val x := items; return 0;", "OWNERSHIP"),
            ("let Array<int> items = [1]; val x := take! items; return items.size;", "MOVED"),
        })
            Reject(body, code);
        Reject("return f(x := 5);", "TYPE", "fnc f(int n): int { return n; } ");

        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET pairs and `key := value`");
    }
}

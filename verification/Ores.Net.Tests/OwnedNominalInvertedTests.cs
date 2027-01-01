using System.Reflection;
using Ores.Net.Compiler;

/// <summary>InvertedArray: ordinary object code over one array per field (atto-spec chapter 27).</summary>
internal static class OwnedNominalInvertedTests
{
    private const string Folder = "owned-inverted-v1";
    private const string Namespace = "Oreslang.Generated.Inverted";
    private const string Nothing = " pub fnc main(): int { return 0; }";

    private const string Point = """
        define inverted class Point as
          pub let int x;
          pub let int y;
          pub val int id = 0;
          pub total(): int { return self.x + self.y; }
          pub shift(mut self)(int by): void { self.x = self.x + by; return; }
          pub constructor(int x, int y) { self.x = x; self.y = y; }
        end
        """;

    // What each function of guest.atto gives; null is a failure while it runs.
    private static readonly (string Function, long? Answer)[] Programs =
    [
        ("methods", 111325L),
        ("loops", 66055L),
        ("functions", 3099349L),
        ("positional", 9757L),
        ("outside_methods", 13034L),
        ("ordinary_array", 62242L),
        ("ordinary_columns", 62242L),
        ("snapshots", 20131L),
        ("erase_swap", 233022L),
        ("growing", 51510204L),
        ("receivers", 404L),
        ("generics", 130206L),
        ("order", 1234150695L),
        ("constructor_uses_self", 15454L),
        ("fields_and_parameters", 7408L),
        ("enums", 9L),
        ("accepts_ownership", 111327L),
        ("recursion", 114412115723L),
        ("index_loops", 9198080678L),
        ("local_row", 1203L),
        ("inferred_generic", 7L),
        ("lambdas", 3124L),
        ("missing1", null),
        ("missing2", null),
        ("missing3", null),
        ("missing4", null),
        ("missing5", null),
        ("missing6", null),
        ("missing7", null),
        ("missing8", null),
        ("missing9", null),
        ("missing10", null),
    ];
    private static readonly List<string> Failures = [];

    internal static void Run()
    {
        RunsCommittedGuest();
        RowsStayInTheirStore();
        Declarations();
        Suspensions();
        PrivateFields();
        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET InvertedArray rows, loops, methods and functions");
    }

    private static void Reject(string source, string code)
    {
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) when (error.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal)) { return; }
        catch (FormatException error) { Failures.Add($"expected {code}, got {error.Message} for {source}"); return; }
        Failures.Add($"expected {code} for {source}");
    }

    private static string Points(string body, string declared = "") => Point + "\n" + declared +
        " pub fnc main(): int { const mut ps = new InvertedArray<Point>(); ps.push(new Point(1, 2)); " + body + " }";

    // The committed C# is what the compiler writes today, and it is part of this test build.
    // After a deliberate change: `Ores.Net.Tests --inverted` prints where the new text is.
    private static void RunsCommittedGuest()
    {
        string folder = Path.Combine(AppContext.BaseDirectory, Folder);
        string now = OresStructuredParser.EmitOwnedNominalCSharp(File.ReadAllText(Path.Combine(folder, "guest.atto")))
            .Replace("namespace Oreslang.Generated;", $"namespace {Namespace};", StringComparison.Ordinal);
        if (now != File.ReadAllText(Path.Combine(folder, "guest.g.cs")))
        {
            string written = Path.Combine(Path.GetTempPath(), Folder + ".guest.g.cs");
            File.WriteAllText(written, now);
            Failures.Add("guest.g.cs is out of date; the new text is in " + written);
        }
        foreach (var (function, answer) in Programs)
        {
            MethodInfo body = typeof(Oreslang.Generated.Inverted.NominalProgram)
                .GetMethod("Call_u0_" + function, BindingFlags.Static | BindingFlags.NonPublic)!;
            long? given;
            try { given = (long)body.Invoke(null, null)!; }
            catch (TargetInvocationException error) when (error.InnerException is IndexOutOfRangeException or ArgumentOutOfRangeException) { given = null; }
            if (given != answer) Failures.Add($"{function} gave {given}, not {answer}");
        }
    }

    private static void RowsStayInTheirStore()
    {
        Reject(Points("val p = ps[0]; ps.push(1, 2); return p.x;"), "BORROW");
        Reject(Points("for (const p of ps) { ps.push(p.x, 2); } return 0;"), "BORROW");
        Reject(Points("for (borrow! mut p of ps) { ps.erase_swap(0); } return 0;"), "BORROW");
        Reject(Points("val q = keep(ps[0]); return q.x;", "fnc keep(Point p): Point { return p; }"), "OWNERSHIP");
        Reject(Points("return eat(ps[0]);", "fnc eat(take! Point p): int { return p.x; }"), "INVERTED");
        Reject(Points("return eat(take! ps[0]);", "fnc eat(take! Point p): int { return p.x; }"), "OWNERSHIP");
        Reject(Points("two(borrow! ps[0], borrow! ps[1]); return 0;", "fnc two(borrow! mut Point a, borrow! mut Point b): void { return; }"), "BORROW");
        Reject(Points("return make()[0].x;", "fnc make(): InvertedArray<Point> { return new InvertedArray<Point>(); }"), "INVERTED");
        Reject(Points("val b = new Box(ps[0]); return 0;", "define class Box as pub val Point p; end"), "INVERTED");
        Reject(Points("return swap(ps[0]);", "fnc swap(rebind Point p): int { return p.x; }"), "INVERTED");
        Reject(Points("val p = true ? ps[0] : ps[0]; return p.x;"), "INVERTED");
        Reject(Points("ps[pick()].x++; return 0;", "fnc pick(): int { return 1; }"), "INVERTED");
        Reject(Points("val mut a = new Array<Point>(); return 0;"), "INVERTED");
        Reject(Points("for (const p of ps) { p.shift(1); } return 0;"), "BORROW");
        Reject(Points("val b = keep(ps[0]); return b.p.x;", "define class Box as pub val Point p; end fnc keep(mut Point p): Box { return new Box(take! p); }"), "INVERTED");
        Reject(Points("ps.pop(); return 0;"), "INVERTED");
        Reject(Points("return f(ps[0]);", "define interface Has as total(): int; end fnc f(Has h): int { return h.total(); }"), "INVERTED");
        // A lambda can take over the store, but not a row, which is only borrowed.
        Reject(Points("const p = ps[0]; val g = |int n| : int -> { return n + p.x; }; return g(4);"), "OWNERSHIP");
        OresStructuredParser.EmitOwnedNominalCSharp(Points("val g = || : int -> { ps.push(new Point(5, 5)); return ps.size; }; return g();"));
        Reject(Points("val g = || : int -> { ps.push(new Point(5, 5)); return ps.size; }; return g() + ps.size;"), "MOVED");
        Reject(Points("val g = |Point p| : int -> { return p.x * 2; }; return g(ps[0]);"), "INVERTED");
        // Only `let` fields change.
        Reject(Points("ps[0].id = 4; return 0;"), "OWNERSHIP");
        // A constructor makes the object, so its field values are not enough.
        Reject(Points("ps.push(1, 2); return 0;"), "INVERTED");
        Reject(Points("let n = ps[0]; ps[0] = n; return 0;"), "BORROW");
    }

    private static void Declarations()
    {
        Reject("define inverted actor A as end" + Nothing, "INVERTED");
        Reject("define inverted enum E as A end" + Nothing, "INVERTED");
        Reject("define inverted interface I as end" + Nothing, "INVERTED");
        Reject("define inverted class S as val Array<int> xs; end" + Nothing, "INVERTED");
        Reject("define inverted class S as val int x; end define inverted class T as val S s; end" + Nothing, "INVERTED");
        Reject("define inverted class N as val N next; end" + Nothing, "INVERTED");
        Reject("define inverted class N as end" + Nothing, "INVERTED");
        Reject("fnc f(InvertedArray<int> xs): void { return; }" + Nothing, "INVERTED");
        Reject("define inverted class N as val int n; me(): N { return self; } end" + Nothing, "OWNERSHIP");
        Reject("define inverted struct S as let int x; end" + Nothing, "INVERTED");
    }

    private static void Suspensions()
    {
        const string declared = """
            susp fnc slow(): int { await process.sleep_async(1); return 1; }
            susp fnc keep(Point p): int { await process.sleep_async(1); return p.x; }
            """;
        foreach (var (body, code) in new[]
        {
            ("val p = ps[0]; await process.sleep_async(1); return p.x;", "BORROW"),
            ("val p = ps[0]; val n = await slow(); return p.x;", "BORROW"),
            ("for (const p of ps) { await process.sleep_async(1); } return 0;", "BORROW"),
            ("for (borrow! mut p of ps) { val n = await slow(); } return 0;", "BORROW"),
            ("ps[0].x = await slow(); return 0;", "INVERTED"),
            ("return await keep(ps[0]);", "INVERTED"),
        }) Reject(Points(body, declared).Replace("pub fnc main", "pub susp fnc main", StringComparison.Ordinal), code);
        // The store itself stays over a suspension; only a row does not.
        OresStructuredParser.EmitOwnedNominalCSharp(Points(
            "val n = await slow(); ps[0].x = n; await process.sleep_async(1); return ps[0].x;", declared)
            .Replace("pub fnc main", "pub susp fnc main", StringComparison.Ordinal));
    }

    private static void PrivateFields()
    {
        foreach (string body in new[] { "return s[0].n;", "return s.get(0, n);", "s[0].n = 3; return 0;" })
            Reject("define inverted class Secret as let int n; pub constructor(int n) { self.n = n; } end " +
                "pub fnc main(): int { const mut s = new InvertedArray<Secret>(); s.push(new Secret(1)); " + body + " }", "VISIBILITY");
    }
}

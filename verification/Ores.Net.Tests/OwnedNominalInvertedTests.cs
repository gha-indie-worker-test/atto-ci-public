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
        ("struct_literals", 9757L),
        ("impl_on_rows", 13034L),
        ("plain_struct", 127L),
        ("struct_field_order", 12L),
        ("nested_structs", 45L),
        ("struct_interface", 32L),
        ("generic_impl", 6L),
        ("several_blocks", 33L),
        ("struct_columns", 1103L),
        ("name_impl", 3L),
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
        Structs();
        ImplBlocks();
        ImportedStructs();
        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET InvertedArray rows, loops, methods and functions, structs and impl blocks");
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
        Reject("define inverted struct S as let x: int; end fnc f(Array<S> xs): void { return; }" + Nothing, "INVERTED");
        Reject("define inverted struct S as xs: Array<int>; end" + Nothing, "INVERTED");
        Reject("define inverted struct S as x: int; end define inverted struct T as s: S; end" + Nothing, "INVERTED");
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

    private static void Structs()
    {
        static string Main(string declared, string body) => declared + " pub fnc main(): int { " + body + " }";
        const string S = "define struct S as int x; let y: int; end";
        Reject(Main(S, "val s = new S(1, 2); return 0;"), "STRUCT");
        Reject(Main(S, "val s = S{x: 1}; return 0;"), "STRUCT");
        Reject(Main(S, "val s = S{x: 1, y: 2, z: 3}; return 0;"), "STRUCT");
        Reject(Main(S, "val s = S{x: 1, x: 2}; return 0;"), "DUPLICATE");
        Reject(Main(S, "val s = S{x: true, y: 1}; return 0;"), "TYPE");
        Reject(Main(S, "const mut s = S{x: 1, y: 2}; s.x = 2; return 0;"), "OWNERSHIP");
        // A struct is never copied silently.
        Reject(Main(S, "val s = S{x: 1, y: 2}; val t = s; return t.x;"), "OWNERSHIP");
        Reject(Main(S + " define struct L as S a; S b; end", "val s = S{x: 1, y: 2}; val l = L{a: take! s, b: take! s}; return 0;"), "MOVED");
        Reject(Main("define class C as pub val int n; end", "val c = C{n: 1}; return 0;"), "STRUCT");
        Reject("define struct Cell<T> as let value: T; end" + Nothing, "GENERIC");
        Reject("define struct S as int x; int x; end" + Nothing, "DUPLICATE");
        Reject("define struct S as int x = 1; end" + Nothing, "STRUCT");
        Reject("define struct S as int x; twice(): int { return 2; } end" + Nothing, "STRUCT");
    }

    private static void ImplBlocks()
    {
        const string S = "define struct S as int x; end ";
        Reject(S + "impl S as end" + Nothing, "IMPL");
        Reject(S + "impl S as pub fnc f(): int { return 1; } end" + Nothing, "IMPL");
        Reject(S + "impl S as pub mtd (self: S) f(): int { return 1; } end" + Nothing, "IMPL");
        Reject(S + "define interface I as f(): int; end impl S implements I as pub mtd f(): int { return 1; } end" + Nothing, "IMPL");
        Reject(S + "impl S as mtd f(): int { return 1; } end impl S as mtd f(): int { return 2; } end" + Nothing, "DUPLICATE");
        Reject(S + "impl S as mtd f(): int { return 1; } end pub fnc main(): int { val s = S{x: 1}; return s.f(); }", "VISIBILITY");
        Reject("impl Unknown as mtd f(): int { return 1; } end" + Nothing, "IMPL");
        Reject("define actor A as receive(ActorMail<int> mail): void { return; } end impl A as mtd f(): void { return; } end" + Nothing, "IMPL");
        Reject("define class P<T> as pub val T a; end impl P<U> as pub mtd f(): int { return 1; } end" + Nothing, "GENERIC");
    }

    // Another file sees only the public fields, and cannot add methods.
    private static void ImportedStructs()
    {
        string folder = Directory.CreateTempSubdirectory("atto-net-structs-").FullName;
        try
        {
            File.WriteAllText(Path.Combine(folder, ".atto.pkg.toml"), "[package]\nname = \"program\"\nversion = \"0.0.0\"\n");
            File.WriteAllText(Path.Combine(folder, "lib.atto"), """
                define pub inverted struct Open as pub let x: int; pub y: int; end
                define pub struct Half as pub x: int; hidden: int; end
                impl Open as pub mtd sum(): int { return self.x + self.y; } end
                pub fnc half(): Half { return Half{x: 1, hidden: 2}; }
                """);
            string Compile(string body)
            {
                string main = Path.Combine(folder, "main.atto");
                File.WriteAllText(main, "import namespace lib from \"./lib.atto\"; " + body);
                try { OresStructuredParser.EmitOwnedNominalModules(main, [folder]); return ""; }
                catch (FormatException error) { return error.Message; }
            }
            foreach (var (body, expected) in new[]
            {
                ("pub fnc main(): int { val o = lib.Open{y: 2, x: 1}; const mut all = new InvertedArray<lib.Open>(); all.push(take! o); all.push(3, 4); return all[0].sum() + lib.half().x; }", ""),
                ("pub fnc main(): int { val h = lib.Half{x: 1, hidden: 2}; return h.x; }", "NET_NOMINAL_VISIBILITY"),
                ("pub fnc main(): int { return lib.half().hidden; }", "NET_NOMINAL_VISIBILITY"),
                ("impl lib.Open as pub mtd f(): int { return 1; } end pub fnc main(): int { return 0; }", "NET_NOMINAL_IMPL"),
            })
                if (Compile(body) is var given && !(expected.Length == 0 ? given.Length == 0 : given.StartsWith(expected, StringComparison.Ordinal)))
                    Failures.Add($"expected '{expected}', got '{given}' for {body}");
        }
        finally { Directory.Delete(folder, recursive: true); }
    }
}

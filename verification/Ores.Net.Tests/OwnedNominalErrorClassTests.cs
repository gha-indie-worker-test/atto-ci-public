using Ores.Net.Compiler;

/// <summary>Error classes, `T: Eq`, and type arguments that a call leaves out.</summary>
internal static class OwnedNominalErrorClassTests
{
    private const string Errors = """
        define class NotFound extends Error as
        end
        define class NoUser extends NotFound as
        end
        define class Box<T> as
          pub val T value;
          pub constructor(T value) { self.value = value; }
        end
        fnc same<T: Eq>(T a, T b): bool { return a eq b; }
        fnc pick<A, B>(A a, B b): B { return b; }
        fnc apply<T>(T value, (fnc(T) => T) change): T { return change(value); }
        fnc open<T>(Box<T> box): int { return 1; }
        fnc size<T>(Array<T> items): int { return items.size; }
        fnc keep<T>(take! Array<T> items): int { return items.size; }
        fnc one(): int { return 1; }

        """;
    private static readonly List<string> Failures = [];

    private static void Has(string body, params string[] parts) => Source(Errors + Entry(body), parts);
    private static string Entry(string body) => "pub fnc main(): int { " + body + " }";

    private static void Source(string source, params string[] parts)
    {
        string code;
        try { code = OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) { Failures.Add($"{error.Message} for {source}"); return; }
        foreach (string part in parts)
            if (!code.Contains(part, StringComparison.Ordinal)) Failures.Add($"missing `{part}` for {source}");
    }

    private static void Reject(string body, string code) => RejectSource(Errors + Entry(body), code);
    private static void RejectSource(string source, string code)
    {
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) when (error.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal)) { return; }
        catch (FormatException error) { Failures.Add($"expected {code} for {source}, got {error.Message}"); return; }
        Failures.Add($"expected {code} for {source}");
    }

    internal static void Run()
    {
        // An error class is an Error with its own name.
        Has("throw! new NotFound(\"gone\");", "GuestResults.CreateError(\"gone\", \"NotFound\")");
        Has("let NoUser e = new NoUser(\"who\"); let Error base = take! e; return base.message.length + base.name.length;", "\"NoUser\"");
        Has("let NoUser e = new NoUser(\"who\"); let NotFound base = take! e; return 0;");
        Reject("let NotFound e = new Error(\"x\"); return 0;", "TYPE");
        Reject("let NoUser e = new NotFound(\"x\"); return 0;", "TYPE");
        Reject("throw! new Box<int>(1);", "TYPE");
        RejectSource("define class Plain as end define class Odd extends Plain as end " + Entry("return 0;"), "CLASS");
        RejectSource("define class A extends B as end define class B extends A as end " + Entry("return 0;"), "CLASS");
        RejectSource("define class More extends Error as pub val int code; end " + Entry("return 0;"), "CLASS");
        RejectSource("define class Twice extends Error as end define class Twice as end " + Entry("return 0;"), "DUPLICATE");

        // T: Eq is checked at each use.
        Has("return same(1, 2) || same<string>(\"a\", \"b\") || same(true, 1 < 2) ? 1 : 0;",
            "same_of_int(", "same_of_String(", "same_of_bool(");
        Reject("let Box<int> a = new Box<int>(1); let Box<int> b = new Box<int>(1); return same(a, b) ? 1 : 0;", "EQUALITY");
        Reject("return same<Array<int>>(new Array<int>(), new Array<int>()) ? 1 : 0;", "EQUALITY");
        RejectSource("fnc top<T: Ord>(T a): T { return a; } " + Entry("return top(1);"), "GENERIC");

        // The type arguments come from the arguments.
        Has("return pick(\"a\", one());", "pick_of_String_int(");
        Has("return pick(1 < 2, 3 > 2) ? 1 : 0;", "pick_of_bool_bool(");
        Has("return pick(pick<int, string>(1, \"a\"), 2);", "pick_of_String_int(");
        Has("return pick(b: 2, a: \"x\");", "pick_of_String_int(");
        Has("return apply(20, |n| -> n + 1);", "apply_of_int(");
        Has("let Box<string> box = new Box<string>(\"a\"); return open(box);", "open_of_String(");
        Has("let Array<string> words = new Array<string>(); return size(words);", "size_of_String(");
        Reject("return same(1, \"a\") ? 1 : 0;", "TYPE");
        RejectSource("fnc none<T>(Option<T> o): int { return 0; } " + Entry("return none(None);"), "GENERIC");

        // The trial reading leaves no trace: one call in the code, and one move.
        string twice = OresStructuredParser.EmitOwnedNominalCSharp(Errors + Entry("return pick(1, one());"));
        if (twice.Split("Call_u0_one()").Length != 3) Failures.Add("expected one declaration and one call of one: " + twice);
        Has("let Array<int> a = new Array<int>(); return keep(take! a);", "OwnedMove.Take(ref");
        Reject("let Array<int> a = new Array<int>(); val int n = keep(take! a); return a.size + n;", "MOVED");

        // `true` and `false` can name functions of a module, and nothing else.
        const string module = "define module check as pub fnc true(bool b): int { return b ? 1 : 0; } end\n";
        Source(module + Entry("return check.true(true);"), "true(");
        RejectSource("fnc true(bool b): int { return 1; } " + Entry("return 0;"), "NAME");

        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET error classes, Eq limits and inferred type arguments");
    }
}

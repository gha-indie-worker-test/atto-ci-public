using Ores.Net.Compiler;

/// <summary>Error classes and catch clauses, `T: Eq`, and type arguments that a call leaves out.</summary>
internal static class OwnedNominalErrorClassTests
{
    private const string Errors = """
        define class NotFound extends Error as
        end
        define class NoUser extends NotFound as
        end
        define class Status extends Error as
          pub val int status;
          val bool retry = true;
        end
        define class Http extends Status as
          pub val String url;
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
        Has("throw! new NotFound(\"gone\");", "new Error_u0_NotFound(\"gone\")");
        Has("let NoUser e = new NoUser(\"who\"); let Error base = take! e; return base.message.length + base.name.length;", "class Error_u0_NoUser : Error_u0_NotFound", "\"NoUser\"");
        Has("let NoUser e = new NoUser(\"who\"); let NotFound base = take! e; return 0;");
        Reject("let NotFound e = new Error(\"x\"); return 0;", "TYPE");
        Reject("let NoUser e = new NotFound(\"x\"); return 0;", "TYPE");
        Reject("throw! new Box<int>(1);", "TYPE");
        RejectSource("define class Plain as end define class Odd extends Plain as end " + Entry("return 0;"), "CLASS");
        RejectSource("define class A extends B as end define class B extends A as end " + Entry("return 0;"), "CLASS");

        // Fields: the message first, then what has no default, inherited ones first.
        Has("throw! new NotFound();", "new Error_u0_NotFound(\"\")");
        Has("let Http e = new Http(\"m\", 404, \"/a\"); return e.status + e.url.length + (e.retry ? 1 : 0);",
            "new Error_u0_Http(\"m\", 404L, \"/a\")", "Field_status", "Field_url");
        RejectSource("define enum Why { early { at: int }, late } define class Refused extends Error as pub val Why why; end " + Entry("return 0;"), "CLASS");
        Reject("throw! new Http(\"m\", 404);", "CALL");
        Reject("throw! new Status();", "CALL");
        Reject("throw! new Status(404, \"m\");", "TYPE");
        Reject("let Error e = new Status(\"m\", 1); return e.status;", "TYPE");
        foreach (var (member, code) in new[]
        {
            ("pub val String message;", "DUPLICATE"), ("pub val int a; pub val int a;", "DUPLICATE"),
            ("pub let int a;", "CLASS"), ("pub val Array<int> a;", "CLASS"), ("pub get(): int { return 1; }", "CLASS"),
        })
            RejectSource($"define class More extends Error as {member} end " + Entry("return 0;"), code);
        RejectSource("define class A extends Error as val int n; end define class B extends A as val int n; end " + Entry("return 0;"), "DUPLICATE");

        // Clauses are tried in order, and the error is a value of the type that its clause names.
        Has("try { return one(); } catch (Status e) { return e.status; } catch (Error e) { return e.message.length; }",
            "is Ores.Net.Runtime.GuestThrowSignal { Error: Error_u0_Status })", "GuestThrowSignal or OverflowException or DivideByZeroException)");
        Has("try { return one(); } catch { return 2; }");
        Has("try { return one(); } catch (Http e) { throw! e; }", "throw Ores.Net.Runtime.GuestResults.Throw(");
        Reject("try { return one(); } catch (e) { return 2; } catch (Status s) { return 3; }", "CATCH");
        Reject("try { return one(); } catch (Box<int> e) { return 2; }", "CATCH");
        Reject("try { return one(); } catch (Error e) { return e.status; }", "TYPE");
        Reject("try { return one(); } catch (Error e) { let Error a = take! e; return e.message.length; }", "MOVED");
        // What one clause consumes is gone after the statement.
        Reject("let Array<int> a = new Array<int>(); let int n = 0; try { set n <- one(); } catch (Status e) { set n <- keep(take! a); } catch { set n <- 1; } return a.size;", "MOVED");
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

using Ores.Net.Compiler;

/// <summary>Tasks as values: inferred types, objects that move into a task, and
/// what is refused. ci/nominal-programs runs the accepted forms.</summary>
internal static class OwnedNominalTaskValueTests
{
    private const string Box = """
        define class Box as
          pub let int n;
          constructor(int n) { self.n = n; }
        end

        """;

    private static int refused;

    private static string Emit(string source) => OresStructuredParser.EmitOwnedNominalCSharp(Box + source);

    private static void Reject(string source, string code, string text = "")
    {
        try { Emit(source); }
        catch (FormatException failure) when (failure.Message.Contains("NET_NOMINAL_" + code, StringComparison.Ordinal) &&
            failure.Message.Contains(text, StringComparison.Ordinal)) { refused++; return; }
        throw new Exception($"Expected {code} ({text}): {source}");
    }

    private static string Body(string body) => "pub susp fnc main(): int { " + body + " }";

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new Exception(message);
    }

    internal static void Run()
    {
        // The type comes from the first `return`, or from what the task is used as.
        Require(Emit(Body("val t = task { return 1; }; return await t;")).Contains("StartTask<long>", StringComparison.Ordinal), "inferred int task");
        Require(Emit(Body("val Future<Option<int>> t = task { return None; }; return (await t).unwrap_or(3);"))
            .Contains("StartTask<GuestOption<long>>", StringComparison.Ordinal), "expected task type");
        Emit(Body("val t = task { return 1; }; val Future<int> r = t; return await r;").Replace("r = t;", "r = take! t;"));
        Emit(Body("val Future<void> t = task { }; t.cancel(); return 0;"));
        Reject(Body("val Future<int> t = task { }; return await t;"), "TASK");
        Reject(Body("val Future<int> t = task { return true; }; return await t;"), "TYPE");
        Reject(Body("val t = task { if true do return 1; fi return false; }; return await t;"), "TYPE");

        // A function that starts tasks ends them, unless it returns a Future.
        const string scope = "OpenTaskScope();";
        string later = Emit("fnc later(): Future<int> { return task { return 1; }; } " + Body("return await later();"));
        Require(later.Split("var __task_scope").Length == 2, "the caller of a function that returns a task owns the task");
        Require(!Emit("susp fnc later(): Future<int> { return task { return 1; }; } pub fnc main(): int { return 0; }")
            .Contains("__task_scope", StringComparison.Ordinal), "a returned task outlives its function");
        Require(Emit(Body("val ch = Channel<int>.bounded(1); val r = nb readch ch; return 0;")).Contains(scope, StringComparison.Ordinal),
            "a pending read ends with its function");

        // Objects move into the task.
        Emit(Body("val b = new Box(1); val t = task { return b.n; }; return await t;"));
        Emit(Body("val b = new Box(1); val t = task { val u = task { return b.n; }; return await u; }; return await t;"));
        Emit("fnc f(rebind Box b): Future<int> { return task { return b.n; }; } " + Body("return await f(new Box(1));"));
        Reject(Body("val b = new Box(1); val t = task { return b.n; }; return b.n + await t;"), "MOVED", "b has already moved");
        Reject(Body("val b = new Box(1); val t = task { return b.n; }; val u = task { return b.n; }; return await u;"), "MOVED");
        Reject(Body("val b = new Box(1); if true do val t = task { return b.n; }; val int x = await t; fi return b.n;"), "MOVED");
        Reject(Body("val b = new Box(1); let int i = 0; while (i < 2) do val t = task { return b.n; }; set i <- i + await t; done return i;"), "OWNERSHIP", "inside a repeating loop");
        Reject("fnc f(Box b): Future<int> { return task { return b.n; }; } " + Body("val b = new Box(1); return await f(b);"), "OWNERSHIP", "`b` is only lent here");
        Reject(Body("val b = new Box(1); val view = borrow! b; val t = task { return b.n; }; return view.n;"), "EFFECT");

        // A variable that can change stays with its function, and so does a function value.
        Reject(Body("let int k = 1; val t = task { return k; }; return await t;"), "OWNERSHIP");
        Reject(Body("let int k = 1; do task { set k <- 2; }; return k;"), "OWNERSHIP");
        Reject("fnc f(): int { val g = || : int -> { let int k = 1; do task { set k <- 2; } return k; }; return g(); } " + Body("return f();"), "EFFECT", "E_EFFECT");
        Reject("fnc f(fnc() => int g): Future<int> { return task { return g(); }; } " + Body("return await f(|| : int -> 1);"), "FUNCTION");
        Reject(Body("let int k = 0; val g = || : int -> { set k <- k + 1; return k; }; val t = task { return k; }; return g();"), "CAPTURE");

        Reject(Body("val Future<int> f = nb readch 3; return await f;"), "TYPE");
        Reject(Body("val ch = Channel<int>.bounded(1); val f = nb writech ch, true; await f; return 0;"), "TYPE");
        Console.WriteLine($"ATTO_NET_TASK_VALUES_PASS refused={refused}");
    }
}

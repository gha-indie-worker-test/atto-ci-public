using Ores.Net.Compiler;

/// <summary>What a lambda may do with objects from outside, and suspending lambdas:
/// atto-spec decisions/2027-01-01-objects-in-lambdas.md. ci/nominal-programs runs the
/// accepted forms.</summary>
internal static class OwnedNominalLambdaTests
{
    private const string Prelude = """
        define class Box as
          pub let mut int n;
          pub constructor(int n) { self.n = n; }
          pub get(): int { return self.n; }
          pub grow(mut self)(): void { set self.n = self.n + 1; return; }
        end
        fnc keep(rebind Box b): int { return b.get(); }
        fnc apply((fnc(int) => int) f): int { return f(1); }
        fnc first((fnc(int) => int) f, rebind mut Box b): int { b.grow(); return f(b.get()); }
        fnc last(rebind mut Box b, (fnc(int) => int) f): int { b.grow(); return f(b.get()); }
        susp fnc slow(int n): int { sleep(1); return n + 1; }
        susp fnc run((susp fnc(int) => int) f): int { return await f(1) + await f(2); }

        """;

    private static int refused;

    private static string Emit(string source) => OresStructuredParser.EmitOwnedNominalCSharp(Prelude + source);

    private static void Reject(string body, string code, string text = "", string before = "", string main = "pub susp fnc")
    {
        string source = $"{before} {main} main(): int {{ val b = new Box(1); {body} }}";
        try { Emit(source); }
        catch (FormatException failure) when (failure.Message.Contains("NET_NOMINAL_" + code, StringComparison.Ordinal) &&
            failure.Message.Contains(text, StringComparison.Ordinal)) { refused++; return; }
        throw new Exception($"Expected {code} ({text}): {source}");
    }

    internal static void Run()
    {
        // A lambda that stays takes the object. The old name is an error, also on one branch only.
        Reject("val f = |int n| -> b.get() + n; return b.get() + f(1);", "MOVED", "`b` moved into a lambda");
        Reject("if b.get() > 0 do val f = |int n| -> b.get() + n; stdio.println(f(1)); fi return b.get();", "MOVED", "`b` moved into a lambda");
        Reject("let mut int i = 0; while i < 2 do val f = |int n| -> b.get() + n; set i = i + f(1); done return i;", "OWNERSHIP", "repeating loop");
        Reject("val f = |int n| -> n; val g = |int n| -> f(n); return f(1) + g(1);", "MOVED", "`f` moved into a lambda");
        Reject("return 0;", "OWNERSHIP", "`c` is only lent here", "fnc k(Box c): fnc(int) => int { return |int n| -> c.get() + n; }");
        Reject("return 0;", "OWNERSHIP", "`f` is only lent here", "fnc k((fnc(int) => int) f): fnc(int) => int { return |int n| -> f(n); }");

        // It can be called again, so its body cannot give the object away.
        Reject("val f = |int n| -> keep(take! b); return f(1);", "OWNERSHIP", "cannot take `b` away");
        Reject("val f = |int n| : Box -> { return b; }; return f(1).get();", "OWNERSHIP", "cannot return `b`");
        Reject("val f = |int n| : int -> { val g = |int m| -> b.get() + m; return g(n); }; return f(1);", "OWNERSHIP", "cannot give `b` to a lambda inside it");
        Reject("let mut Box c = new Box(2); val f = |Box d| : int -> { set c <- d; return c.get(); }; return f(b);", "OWNERSHIP", "cannot borrow what the call can reach");
        Reject("val f = susp |int n| : int -> { sleep(1); return keep(take! b); }; return await f(1);", "OWNERSHIP", "cannot take `b` away");

        // A lambda that is only lent borrows the object for the call.
        Reject("return apply(|int n| -> keep(take! b));", "OWNERSHIP");
        Reject("let mut Box c = new Box(2); return apply(|int n| : int -> { c.grow(); return n; });", "BORROW");
        Reject("let mut Box c = new Box(2); return first(|int n| -> c.get() + n, borrow! mut c);", "BORROW");
        Reject("let mut Box c = new Box(2); return last(borrow! mut c, |int n| -> c.get() + n);", "BORROW", "while it is borrowed");

        // A suspending function is another type, and its call is awaited where it is made.
        Reject("return apply(susp |int n| -> await slow(n));", "TYPE", "found susp fnc(int) => int");
        Reject("val g = |int n| -> n; return await run(g);", "TYPE", "expected susp fnc(int) => int");
        Reject("val f = |int n| -> await slow(n); return f(1);", "EFFECT");
        Reject("val f = susp |int n| -> await slow(n); return await f(1);", "EFFECT", main: "pub fnc");
        Reject("val f = susp |int n| -> await slow(n); val p = f(1); return await p;", "BORROW", "awaited immediately");
        Reject("val f = susp |int n| -> await slow(n); val t = task { return await f(1); }; return await t;", "FUNCTION", "E_TASK_CAPTURE");
        Console.WriteLine($"ATTO_NET_LAMBDAS_PASS refused={refused}");
    }
}

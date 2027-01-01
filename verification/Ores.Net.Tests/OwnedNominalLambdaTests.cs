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

        // A function that may wait needs Sendable type parameters. A class and a method
        // cannot state that, so a call of such a method proves it.
        Reject("return await echo<int>(1);", "GENERIC", "needs `T: Sendable`", "susp fnc echo<T>(rebind T value): T { sleep(1); return value; }");
        Reject("return 0;", "GENERIC", "needs `T: Sendable`", "susp fnc unused<T>(rebind T value): int { return 1; }");
        Reject("return hold<fnc(int) => int>(|int n| -> n);", "GENERIC", "E_GENERIC_BOUND", "fnc hold<T: Sendable>(rebind T value): int { return 1; }");
        Reject("return 0;", "GENERIC", "only a function can limit", "define class C<T: Sendable> as let int n; constructor() { self.n = 1; } end");
        Reject("return 0;", "GENERIC", "only a function can limit", "define class C as let int n; constructor() { self.n = 1; } fnc m<T: Sendable>(rebind T value): int { return 1; } end");
        Reject("return 0;", "GENERIC", "Eq or Sendable, not to Copy", "fnc k<T: Copy>(rebind T value): int { return 1; }");
        const string holder = """
            define class H<T> as let T kept; pub constructor(rebind T value) { self.kept = take! value; }
              pub susp fnc later(): int { sleep(1); return 1; } pub fnc now(): int { return 1; } end
            """;
        Emit(holder + " pub susp fnc main(): int { val h = new H<int>(1); val g = new H<fnc(int) => int>(|int n| -> n); return await h.later() + g.now(); }");
        Reject("val h = new H<fnc(int) => int>(|int n| -> n); return await h.later();", "GENERIC", "later may wait", holder);

        // Several tasks may call a Sendable function at once, so it keeps only copies:
        // atto-spec decisions/2026-12-31-sendable-functions.md.
        const string send = "susp fnc send(Sendable<fnc(int) -> int> f): int { return f(1); }";
        Emit(send + " pub susp fnc main(): int { let mut int k = 1; return await send(|int n| -> n + k) + await send(slow); }");
        Reject("return await send(|int n| -> n + b.get());", "CAPTURE", "E_TASK_CAPTURE", send);
        Reject("return await send(|int n| : int -> { b.grow(); return n; });", "CAPTURE", "E_TASK_CAPTURE", send);
        Reject("let mut int k = 1; return await send(|int n| : int -> { set k <- k + n; return k; });", "CAPTURE", "E_TASK_CAPTURE", send);
        Reject("val g = |int n| -> n; return await send(g);", "TYPE", "expected Sendable<fnc(int) => int>", send);
        Reject("return await send(|int n| -> n > 1);", "TYPE", "", send);
        Reject("return 0;", "EFFECT", "E_SUSP_REQUIRED", "fnc now(Sendable<fnc(int) -> int> f): int { return f(1); }");
        Reject("return 0;", "TYPE", "is for functions", "fnc k(Sendable<int> f): int { return 1; }");
        Reject("return 0;", "TYPE", "expected fnc(int) => int", "fnc k(Sendable<fnc(int) -> int> f): int { return apply(f); }");

        // A Future whose value cannot be copied has one reader.
        const string made = "fnc made(): Future<Box> { return task { return new Box(1); }; }";
        Reject("val f = made(); val s = await Future.settle(f); return (await f).get();", "MOVED", "", made);
        Reject("return await Future.settle(3);", "TYPE", "takes a Future, not int");
        Reject("return await Future.all(3);", "TYPE", "takes a list of Futures");
        Reject("return await Future.any(3);", "TASK", "std.future has the others");
        Reject("val Future<int> f = task { return 1; }; return await f.map(|bool n| -> 1);", "TYPE", "map takes a fnc(int) => U");

        Reject("val Future<int> f = task { return 1; }; return await f.flat_map(|int n| -> 1);", "TYPE", "returns a Future, not int");

        // A suspending call gives its value, so it is not a Future.
        Reject("val int n = slow(1); return await n;", "EFFECT", "typed Future");
        Reject("return await Future.settle(slow(1));", "TYPE", "takes a Future, not int");

        // A Result can be compared with what it may hold.
        const string started = "fnc started(): Future<int> { return task { return 1; }; }";
        Reject("val r = await Future.settle(started()); if r == Err(new Error(\"x\")) { return 1; } return 0;", "EQUALITY", "only Err(#cancelled)", started);
        Reject("val r = await Future.settle(started()); if r == Ok(true) { return 1; } return 0;", "TYPE", "expected int, found bool", started);
        Reject("val r = await Future.settle(made()); if r == Ok(new Box(1)) { return 1; } return 0;", "EQUALITY", "has no equality", made);

        // The number of arguments chooses between generic functions of one name.
        const string pick = "fnc pick<T>(T a): int { return 1; } fnc pick<T>(T a, int n): int { return n; }";
        Reject("return pick(1, 2, 3);", "CALL", "no function pick takes 3 arguments", pick);
        Reject("return apply(pick<int>);", "CALL", "several functions are called pick", pick);
        Reject("return 0;", "DUPLICATE", "", pick + " fnc pick<U>(U only): int { return 2; }");

        Reject("val List<int> fixed_list = [1]; const List<int> none = [1]; none[0] = 2; return 1;", "BORROW", "writable");
        Reject("let mut List<Box> all = [new Box(1)]; all[0] = b; return 1;", "OWNERSHIP");

        // A List is not an Array.
        Reject("let mut List<int> many = [1]; many.add(2); return 1;", "ARRAY", "List operation add");
        Reject("let mut List<int> many = [1]; let mut Array<int> other = take! many; return 1;", "TYPE", "expected Array<int>, found List<int>");

        // `finally` runs on every way out, so it cannot choose one, and what it moves is gone.
        Reject("try { return 1; } finally { return 2; }", "FINALLY", "cannot return");
        Reject("while true { try { b.grow(); } finally { break; } } return 1;", "FLOW", "break requires a local loop");
        Reject("let mut int n = 0; try { set n <- 1; } finally { set n <- keep(take! b); } return b.get();", "MOVED");
        Reject("let mut int n = 0; try { set n <- keep(take! b); } finally { set n <- b.get(); } return n;", "MOVED");
        Reject("let mut int n = 0; try { set n <- 1; } catch (e) { set n <- keep(take! b); } finally { set n <- b.get(); } return n;", "MOVED");
        Reject("try { b.grow(); } return 1;", "SYNTAX", "catch");

        // A tuple owns the objects in it, and is taken apart once.
        Reject("val t = (1, b); return t[0];", "OWNERSHIP");
        Reject("val t = (1, take! b); return b.get();", "MOVED");
        Reject("val t = (1, take! b); val (n, c) = t; val (m, d) = t; return n;", "MOVED");
        Reject("val (n, c, d) = (1, take! b); return n;", "TYPE", "arity");
        Console.WriteLine($"ATTO_NET_LAMBDAS_PASS refused={refused}");
    }
}

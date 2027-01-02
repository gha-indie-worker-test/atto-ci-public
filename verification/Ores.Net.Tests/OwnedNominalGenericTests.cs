using Ores.Net.Compiler;

/// <summary>Generic functions and classes, function values and lambdas: what is accepted and refused.</summary>
internal static class OwnedNominalGenericTests
{
    private static readonly List<string> Failures = [];

    private const string Box = """
        define class Box<T> as
          let mut Option<T> slot = None;
          pub full(): bool { return self.slot.is_some(); }
        end
        fnc boxed<T>(take! T value): Box<T> { let mut Box<T> made = new Box<T>(); made.put(take! value); return made; }
        pub mtd (mut self: Box<T>) put(take! T next): void { self.slot = Some(take! next); }
        pub mtd (mut self: Box<U>) out<KEEP>(): Option<U> { let Option<U> old = take! self.slot; self.slot = None; return old; }
        pub mtd (Box<T> self) peek(): Option<T> { match self.slot over on Some(v) -> { return Some(copy! v); } on None -> { return None; } end }
        define class Chunk as pub val int size = 1; end
        """;
    private static readonly string Boxes = Box.Replace("out<KEEP>", "out", StringComparison.Ordinal);

    private const string Functions = """
        fnc inc(int x): int { return x + 1; }
        fnc big(int x): bool { return x > 10; }
        fnc apply((fnc(int) => int) change, int x): int { return change(x); }
        fnc compose<A, B, C>(rebind (fnc(B) => C) outer, rebind (fnc(A) => B) inner): (fnc(A) => C) { return |A value| -> outer(inner(value)); }
        """;

    private static string Entry(string body) => "\npub fnc main(): int { " + body + " }";

    private static string Emit(string source)
    {
        try { return OresStructuredParser.EmitOwnedNominalCSharp(source).Replace("_u0_", "_", StringComparison.Ordinal); }
        catch (FormatException error) { Failures.Add($"{error.Message} for {source}"); return ""; }
    }

    private static void Has(string source, params string[] parts)
    {
        string code = Emit(source);
        foreach (string part in parts)
            if (!code.Contains(part, StringComparison.Ordinal)) Failures.Add($"missing `{part}` for {source}");
    }

    private static void Reject(string source, string code)
    {
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) when (error.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal)) { return; }
        catch (FormatException error) { Failures.Add($"expected {code}, got {error.Message} for {source}"); return; }
        Failures.Add($"expected {code} for {source}");
    }

    internal static void Run()
    {
        RunsCommittedGuest();
        Classes();
        GenericFunctions();
        FunctionValues();
        Lambdas();
        LambdaState();
        SharedMembers();
        Methods();
        Aliases();
        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET generic functions and classes, function values and lambdas");
    }

    // The committed C# is what the compiler writes today, and it is part of this test build.
    // After a deliberate change: `Ores.Net.Tests --interfaces` prints where the new text is.
    private static void RunsCommittedGuest()
    {
        string folder = Path.Combine(AppContext.BaseDirectory, "owned-generics-v1");
        string now = OresStructuredParser.EmitOwnedNominalCSharp(File.ReadAllText(Path.Combine(folder, "guest.atto")));
        if (now != File.ReadAllText(Path.Combine(folder, "guest.g.cs")))
        {
            string written = Path.Combine(Path.GetTempPath(), "owned-generics-v1.guest.g.cs");
            File.WriteAllText(written, now);
            Failures.Add("guest.g.cs is out of date; the new text is in " + written);
        }
        long answer = Oreslang.Generated.NominalProgram.Run();
        if (answer != 42) Failures.Add($"guest.atto answered {answer}, not 42");
    }

    private static void Classes()
    {
        Has(Boxes + Entry("let mut Box<int> b = boxed<int>(4); return b.out().unwrap_or(0);"), "partial class Class_Box_of_int");
        // A method is compiled when it is called, so `peek` may need more of T than the others.
        Emit(Boxes + Entry("let mut Box<Chunk> b = boxed<Chunk>(new Chunk()); val Option<Chunk> c = b.out(); return b.full() ? 1 : 0;"));
        Reject(Boxes + Entry("let mut Box<Chunk> b = boxed<Chunk>(new Chunk()); val Option<Chunk> c = b.peek(); return 0;"), "COPY");
        // A generic type of a generic type.
        Emit(Boxes + Entry("let mut Box<Box<int>> b = boxed<Box<int>>(boxed<int>(3)); return b.full() ? 1 : 0;"));
        Reject(Boxes + Entry("let mut Box<int, int> b = new Box<int, int>(); return 0;"), "TYPE");
        Reject(Boxes + Entry("let mut Box<int> b = new Box<bool>(); return 0;"), "TYPE");
        Reject(Boxes + Entry("let Box<int> b = boxed<int>(4); b.put(5); return 0;"), "BORROW");
        // What `take!` removes from the object has to be put back.
        const string leaky = "define class Hold as let Array<int> items = new Array<int>(); pub drain(mut self)(): Array<int> { ";
        Reject(leaky + "val Array<int> a = take! self.items; return a; } end" + Entry("return 0;"), "MOVED");
        Reject(leaky + "val Array<int> a = take! self.items; if a.size > 0 do self.items = new Array<int>(); fi return a; } end" + Entry("return 0;"), "MOVED");
        Reject(leaky + "val Array<int> a = take! self.items; val int n = self.items.size; self.items = new Array<int>(); return a; } end" + Entry("return 0;"), "MOVED");
        Emit(leaky + "val Array<int> a = take! self.items; self.items = new Array<int>(); return a; } end" + Entry("return 0;"));
    }

    private static void GenericFunctions()
    {
        const string pick = "fnc pick<T>(bool first, take! T a, take! T b): T { if first do return a; fi return b; }\ndefine class Chunk as pub val int size = 1; end\n";
        Has(pick + Entry("return pick<int>(true, 1, 2) + (pick<bool>(false, true, false) ? 1 : 0);"), "Call_pick_of_int(", "Call_pick_of_bool(");
        Emit(pick + Entry("val c = pick<Chunk>(true, new Chunk(), new Chunk()); return c.size;"));
        Has(pick + Entry("return pick(true, 1, 2);"), "pick_of_int(");
        Reject(pick + Entry("return pick<int>(true, 1, false);"), "TYPE");
        Reject(pick + Entry("return pick<void>(true, 1, 2);"), "TYPE");
        // Each use may name a new instance; an endless chain is refused.
        Reject("fnc grow<T>(int n): int { return grow<Option<T>>(n); }" + Entry("return grow<int>(1);"), "LIMIT");
        Has("fnc down<T>(int n): int { if n == 0 do return 0; fi return down<T>(n - 1); }" + Entry("return down<int>(3);"), "EnsureSufficientExecutionStack");
    }

    private static void FunctionValues()
    {
        foreach (string type in new[] { "fnc(int) => int", "fnc(int) -> int", "(int) => int", "(int) -> int", "(int). => int", "(int). -> int",
            "|int|. => int", "|int|. -> int", "Fnc<int, (int)>", "Fnc<int, .(int)>", "Fnc<int, (|int|)>", "Fnc<int, int>", "(fnc(int) => int)" })
        {
            Emit(Functions + Entry($"val {type} f = inc; return apply(f, 1);"));
            Emit(Functions + $"\nfnc use({type} f): int {{ return f(1); }}" + Entry("return use(inc);"));
            Reject(Functions + Entry($"val {type} f = big; return 0;"), "TYPE");
        }
        Emit("fnc seven(): int { return 7; }" + Entry("val || . => int f = seven; return f();"));
        // After a result `:`, `(A, B) ->` is a tuple and then the body.
        Emit("fnc pair(): (int, int) -> Tuple.of(1, 2);" + Entry("return 0;"));
        Reject(Functions + Entry("return apply(inc, true);"), "TYPE");
        Reject(Functions + Entry("val f = inc; return f();"), "CALL");
        Reject("fnc eat(take! Array<int> a): int { return 0; }" + Entry("val f = eat; return 0;"), "FUNCTION");
        Reject("susp fnc wait(): int { return 0; }" + Entry("val f = wait; return f();"), "BORROW");
        Reject(Functions + Entry("val Channel<(fnc(int) => int)> c = Channel<(fnc(int) => int)>.bounded(1); return 0;"), "FUNCTION");
    }

    private static void Lambdas()
    {
        Emit(Functions + Entry("val f = compose<int, int, bool>(big, inc); return f(10) ? 1 : 0;"));
        Emit(Functions + Entry("val int by = 3; return apply(|x| -> x * by, 2) + apply(|x: int| -> x, 1) + apply(|int x| : int -> { return x; }, 1);"));
        Emit(Entry("val f = || -> 7; val g = |int a, int b| -> a + b; return f() + g(1, 2);"));
        Reject(Entry("val f = |x| -> x; return 0;"), "TYPE");
        // A lambda copies a variable that it only reads. A lent lambda uses an object of its function.
        Has(Functions + Entry("let int by = 3; val (fnc(int) => int) f = |x| -> x * by; set by <- 4; return apply(f, 2);"), "Func<long, Func<long, long>>");
        Emit(Functions + Entry("val Array<int> a = [1]; return apply(|x| -> x + a.size, 2) + a.size;"));
        Reject("define class C as let int n = 1; pub make(): (fnc() => int) { return || -> self.n; } end" + Entry("return 0;"), "RECEIVER");
        Reject(Functions + Entry("return apply(|int x| -> x > 1, 2);"), "TYPE");
        Emit("fnc first(fnc(int, int) => (int, int) f): int { val (a, b) = f(1, 2); return a; }" + Entry("return first(|int a, int b| : (int, int) -> (b, a));"));
        // `(a, b)` is a tuple, and a tuple can be taken apart into fixed or changing names.
        Has(Entry("let (a, b) = (1, 2 * 3); set a <- a + b; val t = (true, false, true); return t[0] ? a : b;"), "new GuestTuple3<bool>(true, false, true)");
        Reject(Entry("val (a, b) = (1, 2); set a <- 3; return a;"), "OWNERSHIP");
        Reject(Entry("val (a, b) = (1, true, 2); return a;"), "TYPE");
        Reject(Entry("val (a, b) = (1, 2, 3); return a;"), "TYPE");
    }

    private static void LambdaState()
    {
        const string step = "let int n = 0; val f = || : int -> { set n <- n + 1; return n; }; ";
        Emit(Entry(step + "return f() + f();"));
        // The lambda owns a variable that it changes.
        Reject(Entry(step + "return f() + n;"), "CAPTURE");
        Reject(Entry(step + "set n <- 5; return f();"), "CAPTURE");
        Reject(Entry("let String s = \"a\"; val f = || : void -> { set s <- s + \"b\"; }; set s <- \"c\"; f(); return 0;"), "CAPTURE");
        Reject(Entry("let int n = 0; if n == 0 do " + step[15..] + "val int a = f(); fi return n;"), "CAPTURE");
        Reject(Entry("let int n = 0; for (let int i = 0; i < 2; i++) do " + step[15..] + "val int a = f(); done return 1;"), "MOVED");
        Reject(Entry("val int n = 0; " + step[15..] + "return f();"), "OWNERSHIP");
        // The result type comes from the first return, and every path has to return.
        Emit(Entry("val f = |int n| -> { if n < 0 do return \"neg\"; fi return \"pos\"; }; return f(1) == \"pos\" ? 1 : 0;"));
        Reject(Entry("val f = |int n| -> { if n < 0 do return \"neg\"; fi return 1; }; return 0;"), "TYPE");
        Reject(Entry("val f = |int n| : int -> { if n < 0 do return 1; fi }; return 0;"), "RETURN");
        Reject(Entry("for (let int i = 0; i < 2; i++) do val f = || : void -> { break; }; f(); done return 1;"), "FLOW");
        // Only one task may hold a function, because it may change what it keeps.
        const string run = "define class Box as pub val (fnc(int) => int) f; pub constructor(rebind (fnc(int) => int) f) { self.f = take! f; } end\n" +
            "fnc inc(int x): int { return x + 1; }\nsusp fnc run((fnc(int) => int) f): int { await process.sleep_async(1); return f(1); }\n" +
            "susp fnc open(take! Box b): int { await process.sleep_async(1); return b.f(1); }\npub susp fnc main(): int { val g = inc; ";
        Emit(run + "return await run(g); }");
        Emit(run + "val t = task<int> { let int k = 1; val h = || : int -> { set k <- k + 1; return k; }; return h(); }; return await t; }");
        Reject(run + "val Future<int> a = run(g); return await a; }", "BORROW");
        Reject(run + "val Future<int> a = open(new Box(take! g)); return await a; }", "BORROW");
        Reject(run + "val t = task<int> { return g(1); }; return await t; }", "FUNCTION");
        Reject(run + "val t = task<Box> { return new Box(inc); }; val b = await t; return 1; }", "FUNCTION");
        Reject(run + "val ch = Channel<Box>.bounded(1); writech ch, new Box(take! g); return 1; }", "FUNCTION");
        Reject(run + "let int k = 1; val t = task<int> { val h = || : int -> { set k <- k + 1; return k; }; return h(); }; return await t; }", "OWNERSHIP");
    }

    // The bodies are the shared functions of alloc/option_with and alloc/result_with.
    private static void SharedMembers()
    {
        const string point = "define class P as pub val int x; pub constructor(int x) { self.x = x; } end\n";
        Has(Entry("val Option<int> o = Some(3); return o.map(|v| -> v > 1).unwrap_or(false) ? o.unwrap_or(0) : 0;"), "map_of_int_bool(");
        Has(Entry("val Result<int, String> r = Err(\"abc\"); return r.map_err(|s| -> s.length).unwrap_or_else(|int n| -> n);"), "map_err_of_int_String_int(");
        Emit(Entry("val Option<Result<int, String>> t = Some(Ok(5)); return t.transpose().is_ok() ? 1 : 0;"));
        Has(point + Entry("val Option<P> o = Some(new P(1)); return o.map(|P p| -> p.x).unwrap_or(0);"), "OwnedMove.Take(");
        Reject(point + Entry("val Option<P> o = Some(new P(1)); val int a = o.map(|P p| -> p.x).unwrap_or(0); return o.is_some() ? a : 0;"), "MOVED");
        Reject(Entry("val Option<int> o = Some(1); return o.map_err(|int e| -> e).unwrap_or(0);"), "TAGGED");
        Reject(Entry("val Option<int> o = Some(1); return o.map().unwrap_or(0);"), "GENERIC");
        // A program without a member compiles to the same code as before.
        if (Emit(Entry("val Option<int> o = Some(1); return o.unwrap();")).Contains("u1_", StringComparison.Ordinal))
            Failures.Add("the shared members are compiled without being used");
        // A lambda can leave out types that other arguments give.
        Has("fnc turn<T, U>(T value, (fnc(T) => U) change): U { return change(value); }" + Entry("return turn(20, |n| -> n > 3) ? turn(4, |n| -> n * 2) : 0;"),
            "turn_of_int_bool(", "turn_of_int_int(");
    }

    // Methods with type parameters of their own.
    private static void Methods()
    {
        const string host = """
            define class C as
              let int n = 0;
              pub fnc put<T>(T v): T { set self.n <- 1; return v; }
              pub fnc via<T>(T v): T { return self.put(v); }
              pub fnc get<T>(T v): T { return v; }
              pub fnc get<T>(T v, int k): int { return k; }
              pub fnc get(): int { return self.n; }
              pub static fnc pick<T>(T v): T { return v; }
              pub fnc alike<T: Eq>(T a, T b): bool { return a == b; }
              fnc hidden<T>(T v): T { return v; }
            end
            define class G<T> as
              let T v;
              pub constructor(rebind T v) { self.v = take! v; }
              pub fnc map<U>((fnc(T) => U) f): G<U> { return new G<U>(f(self.v)); }
              pub fnc fold<U>(U start, (fnc(U, T) => U) f): U { return f(start, self.v); }
              pub fnc after<U>(G<U> first, (fnc(U, T) => int) f): int { return f(first.v, first.same(self.v)); }
              fnc same<U>(U u): U { return u; }
            end

            """;
        const string some = "let mut C c = new C(); ";
        Has(host + Entry(some + "return c.put(1) + c.via<int>(2) + c.get(3) + c.get(\"a\", 4) + c.get() + C.pick(5);"),
            "partial class Class_C", "put_of_int(", "via_of_int(", "get_of_String(", "static long Call_pick_of_int(");
        Has(host + Entry("val G<int> g = new G<int>(1); return g.map(|n| -> n > 0 ? \"a\" : \"b\").fold(1, |n, s| -> n + s.length);"), "map_of_String(", "fold_of_int(");
        // A class may read the private members of its other instances.
        Emit(host + Entry("val G<int> g = new G<int>(1); val G<String> s = new G<String>(\"ab\"); return g.after(s, |String a, int b| -> a.length + b);"));
        Reject(host + Entry("val G<int> g = new G<int>(1); return g.v;"), "VISIBILITY");
        // A function of the same name is another declaration.
        Emit("fnc get<T>(T v): int { return 1; }\n" + host + Entry(some + "return c.get(1) + get(\"a\");"));
        // It needs a writable object exactly when its body changes one.
        Emit(host + "fnc f(C c): int { return c.get(1); }" + Entry("return f(new C());"));
        Reject(host + "fnc f(C c): int { return c.put(1); }" + Entry("return f(new C());"), "BORROW");
        Reject(host + "fnc f(C c): int { return c.via(1); }" + Entry("return f(new C());"), "BORROW");
        Reject("define class H as let int n = 0; pub fnc x<T>(self)(T v): T { set self.n <- 1; return v; } end" + Entry("let mut H h = new H(); return h.x(1);"), "OWNERSHIP");
        Reject(host + Entry(some + "return c.hidden(1);"), "VISIBILITY");
        Reject(host + Entry(some + "return c.get(1, 2, 3);"), "CALL");
        Reject(host + Entry("return C.put(1);"), "CALL");
        Reject(host + Entry(some + "return c.get<int, int>(1);"), "TYPE");
        Reject(host + Entry(some + "return c.get<String>(1).length;"), "TYPE");
        Reject(host + Entry(some + "return c.alike(new C(), new C()) ? 1 : 0;"), "EQUALITY");
        Reject("define class H as pub fnc x<T>(int v): int { return v; } end" + Entry("val H h = new H(); return h.x(1);"), "GENERIC");
        Reject("define class H<T> as pub fnc x<T>(T v): T { return v; } end" + Entry("val H<int> h = new H<int>(); return 0;"), "GENERIC");
        Reject("define interface I as x<T>(T v): T; end" + Entry("return 0;"), "GENERIC");
        Reject("define class H as pub fnc x<T>(T v): T { return v; } pub fnc x(int v): int { return v; } end" + Entry("return 0;"), "OVERLOAD");
        Reject("define class H as pub fnc x<T>(T v): T { return v; } pub fnc x<U>(U v): U { return v; } end" + Entry("return 0;"), "OVERLOAD");
    }

    private static void Aliases()
    {
        const string names = """
            type Change = fnc(Number) => int;
            type Number = int;
            define type Place as Point;
            type Row = Array<Number>;
            fnc inc(int x): int { return x + 1; }
            fnc keep(rebind Change f): fnc(int) => int { return take! f; }
            fnc hold<T>(T value): T { return value; }
            fnc first(Row row): Number { return row[0]; }
            define class Point as pub val Number x = 3; end
            """;
        Emit(names + Entry("val Change f = keep(inc); val fnc(int) => int g <- f; val Point p = new Place(); val Row r = [4]; return g(hold<Number>(1)) + p.x + first(r);"));
        Reject(names + Entry("val Change f = |int x| -> x > 1; return 0;"), "TYPE");
        Reject("type A = B; type B = A;" + Entry("return 0;"), "TYPE");
        Reject("type A = Array<A>;" + Entry("return 0;"), "TYPE");
        Reject("type A = int; type A = bool;" + Entry("return 0;"), "DUPLICATE");
        Reject("type A = int; define class A as pub val int x = 1; end" + Entry("return 0;"), "DUPLICATE");
        Reject("type int = bool;" + Entry("return 0;"), "NAME");
        Reject("type A = int where self > 0;" + Entry("return 0;"), "SYNTAX");
        Reject("type A = Missing;" + Entry("return 0;"), "TYPE");
    }
}

using Ores.Net.Compiler;

/// <summary>
/// Interfaces, and the other syntax the shared core/alloc/std units use. These cases check
/// what is accepted and refused; scripts/compile-shared-program.sh builds and runs programs.
/// </summary>
internal static class OwnedNominalInterfaceTests
{
    private const string Contracts = """
        define interface Sized as size(): int; end
        define interface Indexed<T> extends Sized as at(int index): T; end
        define interface Sink as put(mut self)(int value): bool; end
        define class Numbers implements Indexed<int>, Sink as
          let mut Array<int> items = new Array<int>();
          pub size(): int { return self.items.size; }
          pub at(int index): int { return self.items.get(index); }
          pub put(mut self)(int value): bool { self.items.add(value); return true; }
        end
        fnc total(Indexed<int> items): int {
          let mut int sum = 0;
          for (let int i = 0; i < items.size(); set i <- i + 1) { set sum <- sum + items.at(i); }
          return sum;
        }
        fnc count(Sized items): int { return items.size(); }
        fnc fill(mut Sink to): bool { return to.put(1); }
        """;

    private static readonly List<string> Failures = [];

    private static string Emit(string source)
    {
        try { return OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) { Failures.Add($"{error.Message} for {source}"); return ""; }
    }
    private static string Entry(string body) => "\npub fnc main(): int { " + body + " }";

    private static void Has(string source, params string[] parts)
    {
        string code = Emit(source).Replace("Class_u0_", "Class_", StringComparison.Ordinal);
        foreach (string part in parts)
            if (!code.Contains(part, StringComparison.Ordinal)) Failures.Add($"missing `{part}` for {source}");
    }

    private static void Reject(string source, string code)
    {
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException error) when (error.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal)) { return; }
        catch (FormatException error) { Failures.Add($"expected {code} for {source}, got {error.Message}"); return; }
        Failures.Add($"expected {code} for {source}");
    }

    internal static void Run()
    {
        Interfaces();
        Receivers();
        Matches();
        Constructors();
        SmallForms();
        Modules();
        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET interfaces, receivers, borrowed matches and shared-library syntax");
    }

    private static void Interfaces()
    {
        const string use = "let mut Numbers n = new Numbers(); fill(borrow! mut n); return total(n) + count(n);";
        Has(Contracts + Entry(use), "internal interface Class_Indexed_of_int : Class_Sized",
            "internal sealed class Class_Numbers : Class_Indexed_of_int, Class_Sink");
        // One interface per set of arguments, however often it is named.
        string twice = Emit(Contracts + "\nfnc again(Indexed<int> a, Indexed<int> b): int { return a.size() + b.size(); }" + Entry(use));
        if (twice.Split("internal interface Class_u0_Indexed_of_int").Length != 2) throw new Exception("generic interface emitted twice");

        Reject(Contracts + "\ndefine class Short implements Indexed<int> as pub at(int index): int { return index; } end" + Entry("return 0;"), "TYPE");
        Reject(Contracts + "\ndefine class Wrong implements Indexed<int> as pub size(): int { return 0; } pub at(int index): bool { return true; } end" + Entry("return 0;"), "TYPE");
        Reject(Contracts + Entry("let Numbers n = new Numbers(); fill(borrow! mut n); return 0;"), "BORROW");
        Reject(Contracts + "\nfnc text(Indexed<String> items): int { return items.size(); }" + Entry("val n = new Numbers(); return text(n);"), "TYPE");
        Reject("define interface A extends B as a(): int; end\ndefine interface B extends A as b(): int; end" + Entry("return 0;"), "TYPE");
        Reject("define interface A as a(): int; end\ndefine interface B extends A, A as b(): int; end" + Entry("return 0;"), "DUPLICATE");
        Reject("define interface A as a(): int; end\ndefine interface B extends A as a(): bool; end" + Entry("return 0;"), "TYPE");
        Reject("define class A as pub val int a = 1; end\ndefine interface B extends A as b(): int; end" + Entry("return 0;"), "TYPE");
        Reject(Contracts + "\nfnc pair(Indexed<int, int> items): int { return 0; }" + Entry("return 0;"), "TYPE");
        // Two parents may declare the same method when the signatures agree.
        Emit("""
            define interface Left as size(): int; end
            define interface Right as size(): int; end
            define interface Both extends Left, Right as end
            define class One implements Both as pub size(): int { return 1; } end
            fnc both(Both b): int { return b.size(); }
            """ + Entry("val o = new One(); return both(o);"));
    }

    private static void Receivers()
    {
        const string counter = """
            define class Counter as
              let int value = 0;
              pub bump(): void { self.value = self.value + 1; }
              pub twice(): void { self.bump(); self.bump(); }
              pub read(): int { return self.value; }
              pub fixed(self)(): int { return self.value; }
            end
            pub mtd (mut self: Counter) reset(): void { self.value = 0; }
            """;
        Emit(counter + Entry("let mut Counter c = new Counter(); c.twice(); c.reset(); return c.read() + c.fixed();"));
        // A method that writes, directly or through another, needs a writable object.
        Reject(counter + "\nfnc change(Counter c): void { c.twice(); }" + Entry("return 0;"), "BORROW");
        Emit(counter + "\nfnc look(Counter c): int { return c.read(); }" + Entry("val c = new Counter(); return look(c);"));
        Reject("define class Fixed as let int value = 0; pub set_it(self)(): void { self.value = 1; } end" + Entry("return 0;"), "OWNERSHIP");
    }

    private static void Matches()
    {
        const string chunk = "define class Chunk as pub val int size = 1; end\n";
        // The value inside a borrowed Result stays where it is, so it can be read twice but not taken.
        Has(chunk + "fnc size(Result<Chunk, String> r): int { match r over on Ok(c) -> { return c.size; } on Err(e) -> { return -1; } end }" +
            Entry("val Result<Chunk, String> r = Ok(new Chunk()); return size(r) + size(r);"), ".Peek()");
        Reject(chunk + "fnc steal(Result<Chunk, String> r): Chunk { match r over on Ok(c) -> { return take! c; } on Err(e) -> { return new Chunk(); } end }" +
            Entry("return 0;"), "OWNERSHIP");
        Has(chunk + "fnc own(take! Option<Chunk> o): Chunk { match o over on Some(c) -> { return take! c; } on None -> { return new Chunk(); } end }" +
            Entry("val c = own(Some(new Chunk())); return c.size;"), ".Unwrap()");
        // Small sums are copied out of a borrow; others still have to be moved.
        Has("fnc same(Option<int> o): Option<int> { return o; }" + Entry("return same(Some(1)).unwrap_or(0);"), ".Copy()");
        Reject(chunk + "fnc same(Option<Chunk> o): Option<Chunk> { return o; }" + Entry("return 0;"), "OWNERSHIP");
        // unwrap_or only reads, so a borrowed option works, more than once.
        Has("fnc both(Option<int> o): int { return o.unwrap_or(1) + o.unwrap_or(2); }" + Entry("val Option<int> o = Some(3); return both(o) + o.unwrap_or(4);"), ".UnwrapOr(1L)", ".UnwrapOr(2L)");
        Reject("fnc eat(take! Option<int> o): int { return 1; }" + Entry("let Option<int> o = Some(3); return o.unwrap_or(eat(take! o));"), "MOVED");
        Reject("fnc eat(take! Option<int> o): int { return 1; }" + Entry("let Option<int> o = Some(3); val int n = eat(take! o); return o.unwrap_or(n);"), "MOVED");
    }

    private static void Constructors()
    {
        const string head = "define class Bag as let Array<int> items; ";
        Emit(head + "pub constructor(int n) { let mut Array<int> a = new Array<int>(); for (let int i = 0; i < n; set i <- i + 1) { a.add(i); } self.items = take! a; } end" + Entry("val b = new Bag(1); return 0;"));
        // A loop may run no times, so it cannot be what sets a field.
        Reject(head + "pub constructor(int n) { for (let int i = 0; i < n; set i <- i + 1) { self.items = new Array<int>(); } } end" + Entry("return 0;"), "INIT");
        Reject(head + "pub constructor(int n) { while n > 0 do self.items = new Array<int>(); done } end" + Entry("return 0;"), "INIT");
        Reject("define class One as val int a; pub constructor(int n) { while n > 0 do self.a = n; done } end" + Entry("return 0;"), "INIT");
    }

    private static void SmallForms()
    {
        Has(Entry("val Array<int> a = [1, 2, 3]; return a.size;"), ".Of(1L, 2L, 3L)");
        Reject(Entry("val Array<int> a = [1, true]; return a.size;"), "TYPE");
        Reject(Entry("val a = []; return a.size;"), "TYPE");
        Emit(Entry("return ~5;"));
        Reject(Entry("return ~true;"), "TYPE");
        Emit("define class Gauge as let int v = 0; pub set(mut self)(int n): void { self.v = n; } end" + Entry("let mut Gauge g = new Gauge(); g.set(1); return 0;"));
        Emit(Entry("let mut Array<int> a = [1]; a.add(a.get(0)); a.set(0, a.get(1) + 1); return a.get(0);"));
        Emit(Entry("val parts = \"a,b\".split_literal(\",\"); return \"ab\".contains_literal(\"b\") ? parts.size : 0;"));
    }

    private static void Modules()
    {
        const string body = " define pub class Box as pub val int size = 41; end define pub enum Kind { Round, Square }" +
            " fnc hidden(): int { if 1 == 1 { return 1; } return 2; } pub fnc one(): int { return hidden(); } ";
        const string use = "val geo.shapes.Box b = new geo.shapes.Box(); val geo.shapes.Kind k = geo.shapes.Kind.Round;" +
            " match k over on geo.shapes.Kind.Round -> { return b.size + geo.shapes.one(); } on geo.shapes.Kind.Square -> { return 0; } end";
        Emit("define module geo.shapes as" + body + "end" + Entry(use));
        Emit("define module geo.shapes {" + body + "}" + Entry(use));
        Emit("define module geo {" + body + "}" + Entry("val b = new geo.Box(); return b.size + geo.one();"));
        Emit("define module geo.shapes {" + body + "}\ndefine module geo { pub fnc zero(): int { return 0; } }" + Entry("return geo.shapes.one() + geo.zero();"));
        const string generic = " define pub class Cell<T> as val T item; pub constructor(T item) { self.item = item; } pub get(self)(): T { return self.item; } end" +
            " pub fnc same<T>(T value): T { return value; } ";
        const string generics = "val geo.shapes.Cell<int> c = new geo.shapes.Cell<int>(41); return c.get() + geo.shapes.same<int>(1);";
        Emit("define module geo.shapes as" + generic + "end" + Entry(generics));
        Emit("define module geo.shapes {" + generic + "}" + Entry(generics));
        // A name is free in every callable that does not use the path.
        const string shapes = "define module geo.shapes { fnc hidden(): int { return 1; } pub fnc one(): int { return 1; } }\n";
        Emit(shapes + "define class C as let int count = 40; pub plus(self)(int geo): int { return self.count + geo; }" +
            " pub path(self)(): int { return self.count + geo.shapes.one(); } end" + Entry("val c = new C(); return c.plus(1) + geo.shapes.one();"));
        foreach (string source in new[] {
            shapes + Entry("val int geo = 41; return geo + geo.shapes.one();"),
            shapes + Entry("val int n = geo.shapes.one(); val int geo = 41; return geo + n;"),
            shapes + "define class C as let int geo = 41; pub path(self)(): int { return self.geo + geo.shapes.one(); } end" + Entry("return 0;") })
            try { OresStructuredParser.EmitOwnedNominalCSharp(source); Failures.Add("expected an ambiguous module path for " + source); }
            catch (FormatException error) when (error.Message.StartsWith("E_MODULE_PATH_AMBIGUOUS:", StringComparison.Ordinal)) { }
        Reject(shapes + Entry("return geo.shapes.hidden();"), "VISIBILITY");
        Reject(shapes + shapes + Entry("return geo.shapes.one();"), "IMPORT");
        Reject("define module geo.shapes { pub fnc one(): int { return 1; } end" + Entry("return geo.shapes.one();"), "SYNTAX");
        Reject("define module geo.shapes as pub fnc one(): int { return 1; } }" + Entry("return geo.shapes.one();"), "SYNTAX");
        foreach (string name in new[] { "class", "class.geo", "geo.class", "geo.unless" })
        {
            string source = "define module " + name + " { pub fnc one(): int { return 1; } }" + Entry("return 0;");
            try { OresStructuredParser.EmitOwnedNominalCSharp(source); Failures.Add("expected a reserved module name for " + source); }
            catch (FormatException error) when (error.Message.StartsWith("E_RESERVED:", StringComparison.Ordinal)) { }
        }
    }
}

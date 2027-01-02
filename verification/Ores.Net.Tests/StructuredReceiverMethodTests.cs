using System.Reflection;
using Ores.Net.Compiler;

// Calls of void functions, and methods declared outside a class without fields.
// Accepted programs run on the CLR from the emitted assembly.
internal static class StructuredReceiverMethodTests
{
    private const string X = "define class X as end\n";
    private const string New = "pub fnc main(): int { val x = new X(); ";

    private static Func<long> Compile(string source) => Load(_ => OresStructuredCfgLowering.LowerModule(source));

    private static Func<long> Load(Func<string, VerifiedCfgModule> compile)
    {
        string folder = Directory.CreateTempSubdirectory("atto-receiver-").FullName;
        try
        {
            string output = Path.Combine(folder, "OresGenerated.dll");
            CilEmitter.EmitLibrary(compile(folder), output);
            return Assembly.Load(File.ReadAllBytes(output))
                .GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
                .GetMethod("Run", BindingFlags.Public | BindingFlags.Static)!
                .CreateDelegate<Func<long>>();
        }
        finally { Directory.Delete(folder, recursive: true); }
    }

    private static void Returns42(string source)
    {
        long actual;
        try { actual = Compile(source)(); }
        catch (Exception error) { throw new Exception($"{error.Message}\n{source}", error); }
        if (actual != 42) throw new Exception($"Expected 42, got {actual}\n{source}");
    }

    private static void Overflows(string source)
    {
        var run = Compile(source);
        try { run(); }
        catch (OverflowException) { return; }
        throw new Exception("The call or its argument did not run\n" + source);
    }

    private static void Rejects(string source, string expected)
    {
        try { OresStructuredCfgLowering.LowerModule(source); }
        catch (FormatException error) when (error.Message.Contains(expected, StringComparison.Ordinal)) { return; }
        catch (Exception error) { throw new Exception($"Expected '{expected}', got {error.Message}\n{source}", error); }
        throw new Exception($"Expected '{expected}', but it compiled\n{source}");
    }

    public static void Run()
    {
        VoidCalls();
        Methods();
        RejectedMethods();
    }

    private static void VoidCalls()
    {
        foreach (string keyword in new[] { "fnc", "routine" })
            foreach (string parameters in new[] { "int a, bool b", "a: int, b: bool", "int a, b: bool", "a: int, bool b" })
                Returns42($"{keyword} hi({parameters}) -> void {{}}\npub fnc main(): int {{ hi(1, true); return 42; }}");
        Returns42("fnc hi(): void { return; } fnc twice(): void { hi(); hi(); } pub fnc main(): int { twice(); return 42; }");
        Returns42("fnc hi(int a): void { if a > 1 { return; } } pub fnc main(): int { let n = 0; while n < 3 { hi(n); set n <- n + 1; } if n == 3 { hi(n); } else { hi(0); } return 39 + n; }");
        Returns42("fnc hi(Option<int> a, bool b): void {} pub fnc main(): int { hi(Some(1), false); hi(None, true); return 42; }");
        LinkedVoidCalls();

        // The call and its arguments really run.
        const string boom = "fnc boom(int a): int { return 9223372036854775807 + a; } ";
        Overflows(boom + "fnc hi(int a): void { val b = boom(a); } pub fnc main(): int { hi(1); return 42; }");
        Overflows(boom + "fnc hi(int a): void {} pub fnc main(): int { hi(boom(1)); return 42; }");

        const string hi = "fnc hi(int a): void {} ";
        foreach (string use in new[] { "return hi(1);", "val y = hi(1); return 42;", "val int y = hi(1); return 42;",
            "return 1 + hi(1);", "hi(hi(1)); return 42;", "val y = 1 |> hi; return 42;" })
            Rejects(hi + "pub fnc main(): int { " + use + " }", "E_VOID_VALUE");
        Rejects(hi + "pub fnc main(): int { hi(); return 42; }", "arity mismatch");
        Rejects(hi + "pub fnc main(): int { hi(true); return 42; }", "argument type mismatch");
        Rejects(hi + "pub fnc main(): int { hi(1) return 42; }", "Expected ';'");
        Rejects(hi + "pub fnc main(): int { val hi = 1; hi(1); return 42; }", "not a statically bound callable");
        Rejects("fnc hi(): void { hi(); } pub fnc main(): int { return 42; }", "Undefined local 'hi'");
        Rejects("fnc f(): int { return 1; } pub fnc main(): int { f(); return 42; }", "E_UNSUPPORTED: ignoring the value");
    }

    // A void function of another file.
    private static void LinkedVoidCalls()
    {
        static Func<long> Linked(string body) => Load(folder =>
        {
            File.WriteAllText(Path.Combine(folder, "lib.atto"), "define module lib as\n" +
                "  pub fnc hi(int a): void { val b = 9223372036854775806 + a; }\n" +
                "  pub fnc pick(int a, b: int): int { return a - b; }\nend\n");
            string main = Path.Combine(folder, "main.atto");
            File.WriteAllText(main, "import module lib from \"./lib.atto\";\npub fnc main(): int { " + body + " }\n");
            return OresSourceModuleCompiler.Compile(main, new[] { folder }).Module;
        });
        if (Linked("lib.hi(1); return lib.pick(50, 8);")() != 42) throw new Exception("Linked void call");
        try { Linked("lib.hi(2); return 42;")(); }
        catch (OverflowException) { return; }
        throw new Exception("The linked void call did not run");
    }

    private static void Methods()
    {
        foreach (string receiver in new[] { "X self", "self: X", "X", "X _" })
            Returns42(X + $"pub mtd ({receiver}) hi(a: int, bool b): void {{ return; }}\n" +
                $"pub mtd ({receiver}) pick(int a, b: int) -> int {{ return a - b; }}\n" +
                New + "x.hi(1, true); return x.pick(50, 8); }");
        // The class may follow its methods, and a method may follow a function that uses the class.
        Returns42("pub mtd (X self) f(int a): int { return a; }\n" + X + New + "return x.f(42); }");
        Returns42(X + "pub mtd (X self) f(): int { return 42; } fnc g(): int { val x = new X(); return x.f(); } pub fnc main(): int { return g(); }");
        Returns42("define pub class X as end pub mtd (X self) f(): int { return 42; } pub fnc main(): int { return new X().f(); }");
        // The class of a local may be written out, on either side of its name.
        foreach (string kind in new[] { "val", "let", "const" })
            foreach (string local in new[] { "x", "X x", "x: X" })
                Returns42(X + "pub mtd (X self) f(int a): int { return a; } pub fnc main(): int { " + kind + " " + local + " = new X(); return x.f(42); }");
        Returns42(X + "pub mtd (X self) f(int a): int { return a; } fnc g() -> int :: val x: X = new X(), x.f(42) end\npub fnc main(): int { return g(); }");
        // A prefix return type, and methods that call each other.
        Returns42(X + "mtd (X self) int <- two() { return 2; } pub mtd (X self) f(int a): int { return a + self.two(); } " + New + "return x.f(40); }");
        Returns42(X + "mtd (X self) v(): void {} pub mtd (X self) w(): void { self.v(); } " + New + "x.w(); new X().w(); return 42; }");
        // Methods are told apart by class and by number of parameters, and are not functions.
        Returns42(X + "define class Y as end pub mtd (X self) f(): int { return 40; } pub mtd (Y self) f(): int { return 1; } " +
            "pub mtd (Y self) f(int a): int { return a; } fnc f(): int { return 0; } " +
            New + "val y = new Y(); return x.f() + y.f() + y.f((1)) + f(); }");
        Returns42(X + "pub mtd (X self) main(): int { return 40; } pub mtd (X self) init(): int { return 2; } " + New + "return x.main() + x.init(); }");
        Returns42(X + "pub mtd (X self) v(int a): void {} " + New + "let i = 0; while i < 2 { val z = new X(); z.v(i); x.v(i); set i <- i + 1; } return 40 + i; }");
        Overflows(X + "pub mtd (X self) v(int a): void { val b = 9223372036854775807 + a; } " + New + "x.v(1); return 42; }");
    }

    private static void RejectedMethods()
    {
        const string f = X + "pub mtd (X self) f(int a): int { return a; }\n";
        Rejects(f + "pub mtd (X self) f(a: int): int { return a; } " + New + "return x.f(42); }", "Duplicate method X.f/1");
        Rejects(f + "pub mtd (self: X) f(bool b): void {} " + New + "return x.f(42); }", "Duplicate method X.f/1");
        Rejects(X + f + New + "return x.f(42); }", "Duplicate class 'X'");
        Rejects(f + New + "x.f(1); return 42; }", "E_UNSUPPORTED: ignoring the value");
        Rejects(f + New + "return x.g(42); }", "Undefined, recursive or forward method call X.g");
        Rejects(f + New + "return x.f(1, 2); }", "arity mismatch");
        Rejects(f + New + "return x.f(true); }", "argument type mismatch");
        Rejects(f + "pub mtd (X self) f(): int { return 1; } " + New + "return x.f(1, 2); }", "number of arguments");
        Rejects(X + "mtd (X self) f(): int { return 42; } " + New + "return x.f(); }", "E_METHOD_PRIVATE");
        Rejects(X + "pub mtd (X self) v(): void {} " + New + "return x.v(); }", "E_VOID_VALUE");
        Rejects(X + "pub mtd (X self) f(): int { return self.f(); } " + New + "return x.f(); }", "forward method call");
        Rejects(X + "pub mtd (X self) f(int self): int { return 1; } " + New + "return x.f(1); }", "Duplicate typed helper parameter");
        Rejects(X + "pub mtd (X) f(): int { return self.f(); } " + New + "return x.f(); }", "Undefined local 'self'");
        Rejects(X + "pub mtd (Y self) f(): int { return 42; } " + New + "return 42; }", "E_RECEIVER_TYPE: 'Y'");
        Rejects(X + "pub mtd (X other) f(): int { return 42; } " + New + "return 42; }", "Expected ')'");
        Rejects(X + "pub mtd (", "Expected a receiver");
        Rejects(X + "pub mtd (X", "Expected ')'");

        // An instance is not a value.
        foreach (string use in new[] { "return x;", "val y = x; return 42;", "set x <- new X(); return 42;", "return x.f(x);",
            "if x == x { return 1; } return 42;" })
            Rejects(f + New + use + " }", "E_UNSUPPORTED: 'x' is a class instance");
        Rejects(f + New + "val x = new X(); return 42; }", "Duplicate local binding");
        Rejects(f + "pub fnc main(): int { val y = new Y(); return 42; }", "E_RECEIVER_TYPE: 'Y'");
        Rejects(f + "pub fnc main(): int { val x = new X(1); return 42; }", "takes no arguments");
        Rejects(f + "pub fnc main(): int { return new X(); }", "only be used to call its methods");

        // A class without methods outside it is not lowered, nor is one that only looks so.
        Rejects(X + "pub fnc main(): int { return 42; }", "NET_NOMINAL_METHODS_UNSUPPORTED");
        Rejects(X + "fnc mtd(int a): int { return a; } pub fnc main(): int { return mtd(42); }", "NET_NOMINAL_METHODS_UNSUPPORTED");

        foreach (string local in new[] { "Y x", "x: Y" })
            Rejects(f + "define class Y as end pub fnc main(): int { val " + local + " = new X(); return 42; }", "wrong type: 'Y' is given a new 'X'");
        foreach (string local in new[] { "int x", "x: int", "Z x", "x: Z" })
            Rejects(f + "pub fnc main(): int { val " + local + " = new X(); return 42; }", "is not a class in this file");

        // A receiver that changes, and a class that has a body, stay unsupported.
        foreach (string receiver in new[] { "X mut self", "mut self: X", "mut X self" })
            Rejects(X + $"pub mtd ({receiver}) v(): void {{}} " + New + "return 42; }", "UNSUPPORTED");
        Rejects("define class X as int n; end pub mtd (X self) f(): int { return 42; } " + New + "return x.f(); }", "UNSUPPORTED");
        Rejects(X + "define actor A as end pub mtd (X self) f(): int { return 42; } " + New + "return x.f(); }", "UNSUPPORTED");
    }
}

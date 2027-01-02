using Ores.Net.Compiler;

/// <summary>
/// `extension mtd (T self) f(...)` and the calls `value.f(...)`. What the programs
/// return is checked by the guests core/int_methods and alloc/string_methods of
/// atto-common-source and by extension-methods-v1 of atto-platform-conformance.
/// </summary>
internal static class OwnedNominalExtensionTests
{
    private const string Ints = """
        use namespace ints;
        pub extension mtd (int self) is_even(): bool { return (self & 1) == 0; }
        pub extension mtd (self: int) add_twice(int amount): int { return self + amount + amount; }
        extension mtd (int self) half(): int { return self >>> 1; }
        pub fnc next(int n): int { return n + 1; }
        """;

    private const string Shapes = """
        use namespace shapes;
        define pub struct Point as pub let int x; pub let int y; end
        define pub class Crate as
          pub val int side;
          pub constructor(int side) { self.side = side; }
          pub mtd area(): int { return self.side * self.side; }
        end
        define pub class Holder<T> as pub val T left; pub constructor(rebind T left) { self.left = take! left; } end
        define pub enum Color as Red, Green end
        """;

    private const string Main = " pub fnc main(): int { ";

    internal static void Run()
    {
        string folder = Directory.CreateTempSubdirectory("atto-net-extension-").FullName;
        try
        {
            File.WriteAllText(Path.Combine(folder, "ints.atto"), Ints);
            File.WriteAllText(Path.Combine(folder, "shapes.atto"), Shapes);
            var failures = new List<string>();
            foreach (string source in Accepted())
                if (Refusal(folder, source) is { } error) failures.Add($"{error}\n{source}");
            foreach ((string source, string reason) in Refused())
                if (Refusal(folder, source) is var error && error?.Contains(reason, StringComparison.Ordinal) != true)
                    failures.Add($"expected '{reason}', got '{error ?? "no error"}' for\n{source}");
            if (failures.Count > 0) throw new Exception("FAILED: " + string.Join("\nFAILED: ", failures));
            Console.WriteLine($"PASS .NET extension methods accepted={Accepted().Count()} refused={Refused().Count()}");
        }
        finally { Directory.Delete(folder, true); }
    }

    private static IEnumerable<string> Accepted() =>
    [
        "extension mtd (int self) twice(): int { return self + self; }" + Main + "val int n = 21; return n.twice(); }",
        "extension mtd (int self) plus(int a, int b): int { return self + a - b; }" + Main + "return 40.plus(b: 1, a: 3); }",
        "extension mtd (string self) is_yes(): bool { return self == \"yes\"; }" + Main + "return \"yes\".is_yes() ? 42 : 1; }",
        // One name for two types, and a chain.
        "extension mtd (int self) as_int(): int { return self; } " +
            Main + "return 42.as_int().as_int(); }",
        "import extension is_even, add_twice as plus from \"./ints.atto\";" + Main + "return 20.is_even() ? 20.plus(11) : 1; }",
        // Through its namespace an extension needs no import.
        "import namespace ints from \"./ints.atto\";" + Main + "return ints.is_even(2) ? 42 : 1; }",
        // A function and an extension may have the same local name.
        "import extension add_twice as next from \"./ints.atto\"; import fnc next from \"./ints.atto\";" + Main + "return next(39).next(1); }",
        "import struct Point from \"./shapes.atto\"; extension mtd (Point self) one(): int { return 42; }" + Main + "return Point{x: 1, y: 2}.one(); }",
        "import class Crate from \"./shapes.atto\"; extension mtd (Crate self) grown(int n): int { return self.area() + n; }" + Main + "val Crate b = new Crate(6); return b.grown(6); }",
        "import enum Color from \"./shapes.atto\"; extension mtd (Color self) rank(): int { return match self over on Color.Red -> 1 on Color.Green -> 42 end; }" +
            Main + "val Color c = Color.Green; return c.rank(); }",
        "import extension is_even, clamped as limited from \"atto.core/int_methods\";" + Main + "return 2.is_even() ? 50.limited(0, 42) : 1; }",
        "import extension is_even from core.int_methods;" + Main + "return 2.is_even() ? 42 : 1; }",
        // Several names of one file, also of different kinds.
        "import fnc next as is_even, extension is_even from \"./ints.atto\";" + Main + "return 4.is_even() ? is_even(41) : 1; }",
        "import (extension [is_even, add_twice as plus], namespace ints) from \"./ints.atto\";" + Main + "return 20.is_even() ? 20.plus(ints.next(10)) : 1; }",
        "import class Crate, struct Point from './shapes.atto';" + Main + "return new Crate(6).area() + Point{x: 6, y: 1}.x; }",
        "extension mtd (boolean self) not_it(): bool { return !self; }" + Main + "return false.not_it() ? 42 : 1; }",
        // Elsewhere the word is an ordinary name.
        Main + "val int extension = 42; return extension; }",
    ];

    private static IEnumerable<(string Source, string Reason)> Refused() =>
    [
        ("extension mtd (int self) twice(): int { return self + self; }" + Main + "return twice(21); }", "E_UNBOUND: twice is an extension"),
        ("extension mtd (int self) twice(): int { return self + self; }" + Main + "val int n = 1; val f = n.twice; return n; }", "E_UNSUPPORTED: twice is an extension"),
        ("import namespace ints from \"./ints.atto\";" + Main + "return ints.half(4); }", "E_PRIVATE"),
        ("import class Crate, Missing from \"./shapes.atto\";" + Main + "return 1; }", "E_UNBOUND"),
        ("import extension half from \"./ints.atto\";" + Main + "return 42; }", "E_PRIVATE: private extension half"),
        ("import extension next from \"./ints.atto\";" + Main + "return 42; }", "E_IMPORT_KIND: next is not an extension"),
        ("import extension missing from \"./ints.atto\";" + Main + "return 42; }", "E_UNBOUND: the file declares no extension missing"),
        ("import fnc is_even from \"./ints.atto\";" + Main + "return 42; }", "E_IMPORT_KIND: write `import extension`"),
        ("import namespace ints from \"./ints.atto\";" + Main + "return 2.is_even() ? 42 : 1; }", "NET_NOMINAL_"),
        ("extension mtd (int self) to_string(): string { return \"n\"; }" + Main + "return 42; }", "E_EXTENSION_SHADOWS_MEMBER"),
        ("import class Crate from \"./shapes.atto\"; extension mtd (Crate self) area(): int { return 1; }" + Main + "return 42; }", "E_EXTENSION_SHADOWS_MEMBER"),
        ("import extension is_even as call from \"./ints.atto\";" + Main + "return 42; }", "E_EXTENSION_SHADOWS_MEMBER"),
        ("extension mtd (int self) is_even(): bool { return true; } import extension is_even from \"./ints.atto\";" + Main + "return 42; }", "NET_NOMINAL_"),
        ("import extension is_even from \"./ints.atto\"; extension mtd (int self) is_even(): bool { return true; }" + Main + "return 42; }", "E_DUPLICATE"),
        ("extension mtd (int self) f(): int { return 1; } fnc f(): int { return 1; }" + Main + "return 42; }", "E_DUPLICATE"),
        ("extension mtd (int self) f(): int { return 1; } extension mtd (int self) f(int k): int { return k; }" + Main + "return 42; }", "E_DUPLICATE"),
        ("extension mtd (mut self: int) f(): int { return 1; }" + Main + "return 42; }", "E_EXTENSION_RECEIVER"),
        ("extension mtd (Option<int> self) f(): int { return 1; }" + Main + "return 42; }", "E_EXTENSION_RECEIVER"),
        ("define class Local as pub val int x = 1; end extension mtd (Local self) f(): int { return 1; }" + Main + "return 42; }", "E_EXTENSION_OWNED"),
        ("use namespace shapes; import class Crate from \"./shapes.atto\"; extension mtd (Crate self) f(): int { return 1; }" + Main + "return 42; }", "E_EXTENSION_OWNED"),
        ("import class Point from \"./shapes.atto\";" + Main + "return 42; }", "does not select a public class Point"),
        // The receiver of a call is lent, so a value that moved is gone.
        ("import class Crate from \"./shapes.atto\"; extension mtd (Crate self) f(): int { return 1; } fnc keep(take! Crate b): int { return b.side; }" +
            Main + "val Crate b = new Crate(1); val int n = keep(take! b); return b.f() + n; }", "NET_NOMINAL_MOVED"),
    ];

    private static string? Refusal(string folder, string source)
    {
        string path = Path.Combine(folder, "main.atto");
        File.WriteAllText(path, source);
        try { _ = OresStructuredParser.EmitOwnedNominalModules(path, [folder]); return null; }
        catch (FormatException error) { return error.Message; }
    }
}

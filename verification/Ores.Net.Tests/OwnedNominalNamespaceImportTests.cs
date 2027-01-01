using Ores.Net.Compiler;

/// <summary><c>import namespace x from "./x.atto"</c> binds a file's public declarations.</summary>
internal static class OwnedNominalNamespaceImportTests
{
    // No module: its declarations are reached through the imported name.
    private const string Library = """
        import ns deep from "./deep.atto";
        define pub enum Level { Low, High }
        define pub interface Sized as size(): int; end
        define pub class Chunk implements Sized as
          let int width;
          pub constructor(int width) { self.width = width; }
          pub size(): int { return self.width; }
        end
        define class Hidden as pub val int size = 1; end
        pub fnc width_of(Sized item): int { return item.size(); }
        pub fnc same<T>(T value): T { return value; }
        pub fnc deeper(int x): int { return deep.twice(x); }
        fnc private_width(int x): int { return x; }
        """;

    private const string Uses = """

        define class Ten implements lib.Sized as pub size(): int { return 10; } end
        fnc rank(lib.Level level): int { match level over on lib.Level.High -> { return 3; } on lib.Level.Low -> { return 1; } end }
        pub fnc main(): int {
          val lib.Chunk chunk = new lib.Chunk(5);
          return lib.width_of(chunk) + lib.width_of(new Ten()) + lib.same<int>(2) + lib.deeper(4) + rank(lib.Level.High);
        }
        """;

    internal static void Run()
    {
        var failures = new List<string>();
        string folder = Directory.CreateTempSubdirectory("atto-net-namespace-").FullName;
        int accepted = 0, refused = 0;
        try
        {
            Directory.CreateDirectory(Path.Combine(folder, "units"));
            File.WriteAllText(Path.Combine(folder, ".atto.pkg.toml"), "[package]\nname = \"program\"\nversion = \"0.0.0\"\n");
            File.WriteAllText(Path.Combine(folder, "units", "lib.atto"), Library);
            File.WriteAllText(Path.Combine(folder, "units", "deep.atto"), "pub fnc twice(int x): int { return x * 2; }\n");
            File.WriteAllText(Path.Combine(folder, "units", "boxed.atto"), "define module boxed as pub fnc one(): int { return 1; } end\n");

            // `namespace`, `ns` and no keyword mean the same, so they give the same program.
            string first = Compile("import namespace lib from \"./units/lib.atto\";" + Uses);
            foreach (string header in new[]
            {
                "import ns lib from \"./units/lib.atto\";",
                "import lib from './units/lib.atto';",
                "import namespace shapes as lib from \"./units/lib.atto\";",
                "import lib from \"+units/lib.atto\";",
            })
            {
                if (Compile(header + Uses) == first) accepted++;
                else failures.Add("another program for " + header);
            }

            const string Import = "import namespace lib from \"./units/lib.atto\"; ";
            Refuse(Import + "pub fnc main(): int { return lib.private_width(1); }", "NET_NOMINAL_VISIBILITY");
            Refuse(Import + "pub fnc main(): int { return new lib.Hidden().size; }", "NET_NOMINAL_VISIBILITY");
            Refuse(Import + "pub fnc main(): int { return lib.missing(); }", "NET_NOMINAL_VISIBILITY");
            Refuse(Import + "pub fnc main(): int { return width_of(new lib.Chunk(1)); }", "NET_NOMINAL_");
            // What a file imports is not its own.
            Refuse(Import + "pub fnc main(): int { return deep.twice(1); }", "NET_NOMINAL_");
            Refuse(Import + "import lib from \"./units/deep.atto\"; pub fnc main(): int { return 1; }", "NET_NOMINAL_IMPORT: duplicate import lib");
            Refuse("import namespace boxed from \"./units/boxed.atto\"; pub fnc main(): int { return boxed.one(); }", "declares module boxed; write `import module boxed`");
            // A module is never made out of a file that declares none.
            Refuse("import module lib from \"./units/lib.atto\"; pub fnc main(): int { return 1; }", "NET_NOMINAL_IMPORT");
            Refuse("import namespace gone from \"./units/gone.atto\"; pub fnc main(): int { return 1; }", "");
            Refuse("import namespace up from \"../outside.atto\"; pub fnc main(): int { return 1; }", "");
            Refuse("import namespace lib as from \"./units/lib.atto\"; pub fnc main(): int { return 1; }", "");
        }
        finally { Directory.Delete(folder, recursive: true); }
        if (failures.Count != 0) throw new Exception(string.Join("\n---\n", failures));
        Console.WriteLine($"PASS .NET namespace imports of files accepted={accepted + 1} refused={refused}");

        string Compile(string source)
        {
            string main = Path.Combine(folder, "main.atto");
            File.WriteAllText(main, source);
            try { return OresStructuredParser.EmitOwnedNominalModules(main, [folder]).CSharp; }
            catch (FormatException error) { failures.Add($"{error.Message} for {source}"); return ""; }
        }

        void Refuse(string source, string expected)
        {
            string main = Path.Combine(folder, "main.atto");
            File.WriteAllText(main, source);
            try { _ = OresStructuredParser.EmitOwnedNominalModules(main, [folder]).CSharp; failures.Add("accepted: " + source); }
            catch (FormatException error) when (error.Message.Contains(expected, StringComparison.Ordinal)) { refused++; }
            catch (FormatException error) { failures.Add($"expected {expected}, got {error.Message} for {source}"); }
        }
    }
}

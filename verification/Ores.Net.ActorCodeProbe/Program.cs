using Ores.Net.Compiler;

// Which edits of a program change the digest of which actor type, and what
// `atto-deploy plan` is told about it. The cases are those of atto-source.cranelift
// (src/nominal_actor_code_test.rs), and some for what is numbered only here.

const string Program = """
    import fnc shared from "./shared.atto";
    import class Counted, Square from "./shared.atto";
    import interface Shape from "./shared.atto";
    define enum Step { Add { by: int }, Show }
    fnc rate(): int { return 3; }
    fnc price(int n): int { return n * rate(); }
    fnc label(int n): String { return "item " + to_string(n); }
    fnc unused(int n): int { return n + 1; }
    define actor Stock as
      state { let int left = 9; }
      receive(ActorMail<int> mail): void using state.write {
        val int rest = self.handle_state(critical-write |s| -> { set s.left <- s.left - mail.value; return s.left; });
        stdio.println(label(rest));
      }
    end
    define actor Cart as
      state { let int total = 0; }
      receive(ActorMail<int> mail): void using state.write {
        val int sum = self.handle_state(critical-write |s| -> { set s.total <- s.total + price(mail.value); return s.total; });
        stdio.println(label(sum));
        val stock = spawn Stock();
        stock.send(mail.value);
      }
    end
    define actor Log as
      receive(ActorMail<int> mail): void { stdio.println("log " + to_string(mail.value)); }
    end
    define actor Slow as
      state { val ActorRef<Log> log; let Step last = Step.Show; }
      init(ActorRef<Log> log): void using state.write { self.handle_state(critical-write |s| -> { set s.log <- log; }); }
      susp receive(ActorMail<Step> mail): void using state.read {
        val counted = new Counted(4);
        val int kept = shared(counted.twice());
        await process.sleep_async(1);
        val log = self.handle_state(critical-read |s| -> s.log);
        do match mail.value over
          on Add { by } -> { log.send(by + kept); }
          on Show -> { val Shape shape = new Square(kept); log.send(shape.area()); }
        end
      }
    end
    pub susp fnc main(): int {
      val cart = spawn Cart();
      cart.send(2);
      val log = spawn Log();
      log.send(1);
      val slow = spawn Slow(log);
      slow.send(Step.Add { by: 1 });
      return 0;
    }

    """;
const string Library = """
    pub fnc shared(int n): int { return n * 2; }
    pub define interface Shape as
      area(): int;
    end
    pub define class Counted as
      pub val int n;
      pub twice(): int { return self.n * 2; }
    end
    pub define class Square implements Shape as
      val int side;
      pub area(): int { return self.side * self.side; }
    end

    """;
const string Extra = """
    define actor Extra as
      receive(ActorMail<int> mail): void { stdio.println("extra"); }
    end

    """;

string directory = Directory.CreateTempSubdirectory("atto-actor-code-").FullName;
int failures = 0, cases = 0;
try
{
    string Code(string program, string library = Library)
    {
        File.WriteAllText(Path.Combine(directory, "shared.atto"), library);
        File.WriteAllText(Path.Combine(directory, "program.atto"), program);
        File.WriteAllText(Path.Combine(directory, "another.atto"), "pub fnc other(int n): int { return n; }\n");
        var built = OresStructuredParser.EmitOwnedNominalModules(Path.Combine(directory, "program.atto"), [directory]);
        if (built.CSharp.Any(letter => char.IsControl(letter) && letter != '\n')) Fail("the generated program still has marks");
        foreach (string line in built.ActorCode.Split('\n'))
            if (line.Split('\t') is ["actor", _, var digest] && !built.CSharp.Contains($"Code = \"{digest}\"")) Fail("the program does not know its own digest: " + line);
        return built.ActorCode;
    }
    Dictionary<string, string> Digests(string code) => code.Split('\n').Select(line => line.Split('\t'))
        .Where(line => line[0] is "main" or "actor").ToDictionary(line => line.Length == 2 ? "main" : line[1], line => line[^1]);
    string Changed(string before, string after)
    {
        Dictionary<string, string> old = Digests(before), next = Digests(after);
        return string.Join(" ", old.Keys.Union(next.Keys).Where(name => old.GetValueOrDefault(name) != next.GetValueOrDefault(name)).Order(StringComparer.Ordinal));
    }
    string Edit(string text, string from, string to) => text.Contains(from) ? text.Replace(from, to) : throw new InvalidOperationException("the program has no " + from);
    void Fail(string what) { failures++; Console.Error.WriteLine("FAIL " + what); }
    void Same(string what, string found, string expected)
    {
        cases++;
        if (found != expected) Fail($"{what}: [{found}], not [{expected}]");
    }
    string first = Code(Program);
    void Case(string what, string expected, params (string From, string To)[] edits) =>
        Same(what, Changed(first, Code(edits.Aggregate(Program, (text, edit) => Edit(text, edit.From, edit.To)))), expected);
    void LibraryCase(string what, string expected, string from, string to) => Same(what, Changed(first, Code(Program, Edit(Library, from, to))), expected);

    Case("nothing", "");
    Case("a comment", "", ("define actor Cart", "// new\n\ndefine actor Cart"));
    Case("an unused function", "", ("n + 1;", "n + 2;"));
    Case("the name of a function", "", ("label(", "title("));
    Case("text in one type", "Log", ("\"log \"", "\"LOG \""));
    Case("a function of one type", "Cart", ("n * rate()", "n * rate() + 1"));
    Case("a function under that", "Cart", ("return 3;", "return 4;"));
    Case("a shared function", "Cart Stock", ("\"item \"", "\"thing \""));
    Case("a new state field", "Stock", ("let int left = 9;", "let int left = 9; let int more = 0;"));
    Case("the first value of a state field", "Stock", ("left = 9", "left = 8"));
    Case("main", "main", ("cart.send(2)", "cart.send(3)"));
    Case("a new type at the end", "Extra", ("pub susp", Extra + "pub susp"));
    Case("a new type at the start", "Extra", ("define actor Stock", Extra + "define actor Stock"));
    Case("serial", "Stock", ("define actor Stock", "define serial actor Stock"));
    Case("a case of an enum", "Slow", ("define enum Step { Add { by: int }, Show }", "define enum Step { Add { by: int }, Show, More }"), ("on Show ->", "on More -> { }\n      on Show ->"));
    Case("a field of a case that main sends", "Slow main", ("Add { by: int }, Show", "Add { by: int, more: int }, Show"), ("Step.Add { by: 1 }", "Step.Add { by: 1, more: 2 }"), ("on Add { by }", "on Add { by, more }"));
    Case("another order of cases", "Slow main", ("Add { by: int }, Show", "Show, Add { by: int }"));
    Case("the message type", "Log Slow main", ("receive(ActorMail<int> mail): void { stdio.println(\"log \" + to_string(mail.value)); }", "receive(ActorMail<String> mail): void { stdio.println(\"log \" + mail.value); }"),
        ("log.send(1)", "log.send(\"1\")"), ("log.send(by + kept)", "log.send(to_string(by + kept))"), ("log.send(shape.area())", "log.send(to_string(shape.area()))"));
    // Helpers that save locals are numbered over the whole program, and so are its files.
    Case("an earlier wait in another type", "Cart", ("    val int sum = self", "    await process.sleep_async(1);\n    val int sum = self"), ("state { let int total = 0; }\n  receive", "state { let int total = 0; }\n  susp receive"));
    Case("another file before the first", "", ("import fnc shared", "import fnc other from \"./another.atto\";\nimport fnc shared"));
    LibraryCase("a function in another file", "Slow", "return n * 2", "return n * 3");
    LibraryCase("a method", "Slow", "self.n * 2", "self.n * 3");
    LibraryCase("a method that nobody calls", "", "self.n * 2; }", "self.n * 2; }\n  pub thrice(): int { return self.n * 3; }");
    LibraryCase("a field of a class", "Slow", "pub val int n;", "pub val int n;\n  let int more = 0;");
    LibraryCase("a class behind an interface", "Slow", "self.side * self.side", "self.side + self.side");

    // A larger `main` leaves the types as they are.
    string Main(Func<int, string> line, int count) => Edit(Program, "  return 0;\n", string.Concat(Enumerable.Range(0, count).Select(line)) + "  return 0;\n");
    Same("main with more sends", Changed(first, Code(Main(at => $"  cart.send({at});\n", 10))), "main");
    Same("main with more locals", Changed(first, Code(Main(at => $"  val int v{at} = {at} + 1;\n  log.send(v{at});\n", 40))), "main");
    Same("main with more waits", Changed(first, Code(Main(at => $"  val int w{at} = {at};\n  await process.sleep_async(1);\n  log.send(w{at});\n", 5))), "main");
    Same("main with more actors", Changed(first, Code(Main(at => $"  val more{at} = spawn Cart();\n  more{at}.send({at});\n", 12))), "main");
    Same("the name of a type that only main starts", Changed(first, Code(Edit(Program, "Slow", "Late"))), "Late Slow main");
    Same("the name of a type that Cart starts", Changed(first, Code(Edit(Program, "Stock", "Shelf"))), "Cart Shelf Stock");

    string[] Lines(string code) => [.. code.Split('\n').Where(line => line.StartsWith("takes\t") || line.StartsWith("sends\t") || line.StartsWith("starts\t"))];
    const string step = "enum Step{Add{by:int;},Show{}}";
    string[] expected = ["takes Stock int", "takes Cart int", "takes Log int", "takes Slow " + step,
        "sends - Cart int", "sends - Log int", "sends - Slow " + step, "sends Cart Stock int", "sends Slow Log int",
        "starts - Cart", "starts - Log", "starts - Slow", "starts Cart Stock"];
    Same("who sends and starts what", string.Join("\n", Lines(first).Select(line => line.Replace('\t', ' '))), string.Join("\n", expected));
    Same("a program without actors", Code("fnc main(): int { return 0; }\n"), "");

    // HTTP actors are types of their own as well.
    string web = args.Length != 0 ? File.ReadAllText(args[0]) : throw new InvalidOperationException("usage: Ores.Net.ActorCodeProbe web.atto");
    string served = Code(web);
    Same("an HTTP actor", Changed(served, Code(Edit(web, "v1 solo", "v2 solo"))), "Solo");
    Same("a method of an HTTP actor", Changed(served, Code(Edit(web, "return \"v1 \"", "return \"v2 \""))), "Counter");
    Same("main of a server", Changed(served, Code(Edit(web, "\"stopping\"", "\"stops\""))), "main");
}
finally { Directory.Delete(directory, recursive: true); }
Console.WriteLine($"{cases - failures} of {cases} actor code cases pass");
return failures == 0 ? 0 : 1;

using Ores.Net.Compiler;

/// <summary>Native threads, atto-spec chapter 30: which programs run and join every
/// thread. Cranelift checks the same cases. fixtures/threads-v1 runs the accepted forms.</summary>
internal static class OwnedNominalThreadTests
{
    private const string Declarations = """
        define class Job as pub val int size; end
        define class Sink as pub val Channel<int> out; end
        fnc work(int n): int { return n; }
        fnc weigh(Job job): int { return job.size; }
        fnc two(int a, int b): int { return a + b; }
        fnc nothing(int n): void { return; }
        fnc drain(Sink sink): int { return 0; }
        fnc noisy(int n): int { stdio.println("hi"); return n; }
        fnc indirect(int n): int { return noisy(n); }
        fnc wait(Channel<int> queue): int { return 1; }
        fnc pass(Result<int, Error> r): int { return 1; }
        susp fnc slow(int n): int { await process.sleep_async(n); return n; }
        fnc now(): int { return process.unix_ms(); }

        """;

    private const string Started = "let h = thread.create(work, 1).run(); ";

    private static string Emit(string body, string root = "susp fnc") =>
        OresStructuredParser.EmitOwnedNominalCSharp($"{Declarations}pub {root} main(): int {{ {body} return 0; }}");

    private static void Reject(string body, string reason, string root = "susp fnc")
    {
        try { Emit(body, root); }
        catch (FormatException failure) when (failure.Message.Contains(reason, StringComparison.Ordinal)) { return; }
        catch (FormatException failure) { throw new Exception($"Expected {reason} for: {body}\nfound {failure.Message}"); }
        throw new Exception($"Expected {reason}, but this compiled: {body}");
    }

    internal static void Run()
    {
        string[] accepted =
        [
            "let w = thread.create(work, 1); let h = w.run(); let n = await h.join();",
            "let n = await thread.create(work, 1).run().join();",
            "let h = thread.create(weigh, new Job(1)).run(); let n = await h.join();",
            "val job = new Job(1); let h = thread.create(weigh, take! job).run(); let n = await h.join();",
            "let h = thread.create(nothing, 1).run(); await h.join();",
            "let h = thread.create(work, 1) with {}.run(); let n = await h.join();",
            "let h = thread.create(work, 1) with { stack_size = 300000; name = \"a\"; }.run(); let n = await h.join();",
            Started + "if now() > 0 do let n = await h.join(); else let m = await h.join(); fi",
            Started + "if now() > 0 do throw! new Error(\"x\"); fi let n = await h.join();",
            Started + "if now() > 0 do return await h.join(); fi let n = await h.join();",
            Started + "loop { let n = await h.join(); break; }",
            Started + "try { let n = await h.join(); } catch (e) { stdio.println(\"c\"); }",
            Started + "try { val a = now(); } finally { let n = await h.join(); }",
            Started + "val r = trap! await h.join(); if r.is_err() do return 1; fi",
            "val t = task<int> { let h = thread.create(work, 2).run(); return await h.join(); }; val n = await t;",
            "task scope { let h = thread.create(work, 1).run(); let n = await h.join(); }",
            "let h = (trap! thread.create(work, 1).run()).unwrap(); let n = await h.join();",
            "match trap! thread.create(work, 1).run() over on Ok(h) -> { let n = await h.join(); } on Err(e) -> { return 1; } end",
            "val r = trap! thread.create(work, 1).run(); match r over on Ok(h) -> { let n = await h.join(); } on Err(e) -> { return 1; } end",
        ];
        foreach (string body in accepted)
            try { Emit(body); }
            catch (FormatException failure) { throw new Exception($"Refused: {body}\n{failure.Message}"); }

        string[] forgotten =
        [
            "thread.create(work, 1);",
            "let w = thread.create(work, 1);",
            "thread.create(work, 1).run();",
            Started,
            Started + "if now() > 0 do let n = await h.join(); fi",
            Started + "if now() > 0 do return 1; fi let n = await h.join();",
            Started + "return 1; ",
            "for (let int i = 0; i < 3; set i <- i + 1) { let h = thread.create(work, i).run(); }",
            "for (let int i = 0; i < 3; set i <- i + 1) { let h = thread.create(work, i).run(); if i > 1 do break; fi let n = await h.join(); }",
            "for (let int i = 0; i < 3; set i <- i + 1) { let h = thread.create(work, i).run(); if i > 1 do continue; fi let n = await h.join(); }",
            Started + "for (let int i = 0; i < 3; set i <- i + 1) { if i > 1 do let n = await h.join(); break; fi }",
            Started + "loop { if now() > 0 do let n = await h.join(); break; fi break; }",
            Started + "try { val a = 1; } catch (e) { let n = await h.join(); }",
            Started + "try { return 1; } finally { let n = await h.join(); }",
            "val t = task<int> { let h = thread.create(work, 2).run(); return 1; }; val n = await t;",
            "val t = task<void> { let h = thread.create(work, 2).run(); }; await t;",
            "task scope { let h = thread.create(work, 1).run(); }",
            "val r = trap! thread.create(work, 1).run();",
            "trap! thread.create(work, 1).run();",
            "match trap! thread.create(work, 1).run() over on Ok(h) -> { val a = 1; } on Err(e) -> { return 1; } end",
            "match trap! thread.create(work, 1).run() over on Ok(_) -> { val a = 1; } on Err(e) -> { return 1; } end",
            "val all = Array.of(thread.create(work, 1).run());",
            "val pair = (thread.create(work, 1).run(), 1);",
        ];
        foreach (string body in forgotten) Reject(body, "E_THREAD");

        // One owner, and one join.
        Reject(Started + "let n = await h.join(); let m = await h.join();", "MOVED");
        Reject("let w = thread.create(work, 1); let h = w.run(); let g = w.run(); let n = await h.join(); let m = await g.join();", "MOVED");
        Reject(Started + "let g = h; let n = await g.join();", "OWNERSHIP");
        Reject(Started + "let pending = h.join(); let n = await pending;", "awaited immediately");
        Reject(Started + "h.join();", "awaited immediately");
        Reject(Started + "val t = task<int> { return await h.join(); }; let n = await t;", "E_THREAD");
        Reject(Started + "val f = |int n| -> { val g = h; return n; }; let n = await h.join();", "E_THREAD");
        Reject("let mut h = thread.create(work, 1).run(); let n = await h.join(); set h <- thread.create(work, 1).run(); let m = await h.join();", "E_THREAD");

        // Only a plain function and plain values go to a thread.
        Reject("let n = await thread.spawn(work, 1).join();", "unknown operation thread.spawn");
        Reject("let n = await thread.create(work).run().join();", "one argument");
        Reject("let n = await thread.create(two, 1).run().join();", "one argument");
        Reject("let n = await thread.create(two, 1, 2).run().join();", "one argument");
        Reject("let n = await thread.create(missing, 1).run().join();", "one argument");
        Reject("let n = await thread.create(|n| -> n, 1).run().join();", "one argument");
        Reject("let n = await thread.create(slow, 1).run().join();", "slow suspends");
        Reject("let n = await thread.create(work, \"a\").run().join();", "TYPE");
        Reject("val job = new Job(1); let n = await thread.create(weigh, job).run().join();", "OWNERSHIP");
        Reject("val job = new Job(1); let n = await thread.create(weigh, take! job).run().join(); let m = job.size;", "MOVED");
        Reject("val queue = Channel<int>.bounded(1); let n = await thread.create(wait, queue).run().join();", "only int, double, bool, string");
        Reject("val queue = Channel<int>.bounded(1); let n = await thread.create(drain, new Sink(queue)).run().join();", "only int, double, bool, string");
        Reject("let n = await thread.create(pass, Ok(1)).run().join();", "only int, double, bool, string");
        Reject("let n = await thread.create(noisy, 1).run().join();", "reaches stdio output");
        Reject("let n = await thread.create(indirect, 1).run().join();", "reaches stdio output");
        Reject("let n = await thread.create(work, 1).start().join();", "only has run");
        Reject("let n = await thread.create(work, 1).run().wait();", "only has join");
        Reject("let w = thread.create(work, 1);", "needs a susp function", root: "fnc");

        foreach ((string options, string reason) in new[]
        {
            ("{ colour = 1; }", "unknown thread option colour"),
            ("{ name = \"a\"; name = \"b\"; }", "name is repeated"),
            ("{ name = 1; }", "TYPE"),
            ("{ stack_size = \"big\"; }", "TYPE"),
            ("{ stack_size: 4 }", "expected '='"),
            ("{ stack_size = 4 }", "expected ';'"),
        })
            Reject($"let n = await thread.create(work, 1) with {options}.run().join();", reason);
        Console.WriteLine($"ATTO_NET_THREADS_PASS accepted={accepted.Length} forgotten={forgotten.Length}");
    }
}

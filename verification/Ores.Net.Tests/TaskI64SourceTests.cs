using Mono.Cecil;
using Ores.Net.Compiler;

internal static class TaskI64SourceTests
{
    internal const string Source = "pub fnc main():int {const Future<int> f = Future.from_task(task {return 6 * 7;}); return await f;}";
    internal const string StdAwaitSource =
        "pub fnc main():int {const Future<int> f = Future.from_task(task {return 6 * 7;}); return f |> std.await;}";
    private const string CanonicalSource =
        "pub susp fnc main():int {val Future<int> f = task<int> { ^ 6 * 7; }; return await f;}";


    internal static void Run()
    {
        var program = TaskI64Source.Check(Source);
        // Both spellings use the same verified producer IR and one observed
        // Future. This is not general coroutine/async source admission.
        var piped = TaskI64Source.Check(StdAwaitSource);
        var typed = TaskI64Source.Check(CanonicalSource);
        var principal = CanonicalSource.Replace("val Future", "val TaskFuture", StringComparison.Ordinal);
        var principalProgram = TaskI64Source.Check(principal);
        if (!principalProgram.Producer.Instructions.SequenceEqual(typed.Producer.Instructions))
            throw new Exception("Direct TaskFuture await changed verified producer IR");
        foreach (var (bad, diagnostic) in new[] {
            (principal.Replace("val TaskFuture", "const TaskFuture", StringComparison.Ordinal), "E_CONST"),
            (principal.Replace("return await f;", "val int first = await f; return first + await f;", StringComparison.Ordinal), "E_TASK_RESULT_CONSUMED"),
            (principal.Replace("return await f;", "return f |> std.await;", StringComparison.Ordinal), "E_UNSUPPORTED")
        })
        {
            try { _ = TaskI64Source.Check(bad); }
            catch (FormatException ex) when (ex.Message.Contains(diagnostic, StringComparison.Ordinal)) { continue; }
            throw new Exception("Missing TaskFuture diagnostic: " + diagnostic);
        }
        var longSpelling = TaskI64Source.Check(CanonicalSource.Replace("susp ", "suspends ", StringComparison.Ordinal));
        if (!longSpelling.Producer.Instructions.SequenceEqual(typed.Producer.Instructions))
            throw new Exception("suspends changed the checked producer IR");
        var fixtureSource = File.ReadAllText("tests/fixtures/std-await-v1/task-i64-42.atto");
        _ = TaskI64Source.Check(fixtureSource);
        if (!piped.Producer.Instructions.SequenceEqual(program.Producer.Instructions))
            throw new Exception("std.await changed the checked Task-i64 producer IR");
        if (!typed.Producer.Instructions.SequenceEqual(program.Producer.Instructions))
            throw new Exception("Canonical task<int> changed the checked Task-i64 producer IR");

        var cooperative = TaskI64Source.Check("""
            pub suspends fnc main(): int {
              val TaskFuture<int> f = task<int> {
                rt cooperate;
                val int x = 6 * 7;
                rt cooperate;
                return x;
              };
              return await f;
            }
            """);
        if (cooperative.CooperativeHandoffs != 2)
            throw new Exception("Task-i64 cooperation lost source ordering");

        string timedSource = File.ReadAllText("examples/task-i64-timer.atto");
        var timed = TaskI64Source.Check(timedSource);
        if (timed.TimerHandoffs != 2 || timed.CooperativeHandoffs != 1)
            throw new Exception("Task-i64 parser lost a timer or cooperative handoff");
        _ = TaskI64Source.Check(timedSource.Replace("await std.time.sleep(15ms)",
            "std.time.sleep_blocking(15ms)", StringComparison.Ordinal));
        _ = TaskI64Source.Check(timedSource.Replace("15ms", "18_446_744_073_709_551_615ns",
            StringComparison.Ordinal));
        foreach (var (literal, code) in new[]
        {
            ("-15ms", "E_DURATION_LITERAL"), ("15 ms", "E_DURATION_TYPE"),
            ("15", "E_DURATION_TYPE"), ("15__0ms", "E_DURATION_LITERAL"),
            ("18_446_744_073_709_551_616ns", "E_DURATION_RANGE"),
            ("18_446_744_073_710ms", "E_DURATION_RANGE")
        })
        {
            try { _ = TaskI64Source.Check(timedSource.Replace("15ms", literal, StringComparison.Ordinal)); }
            catch (FormatException error) when (error.Message.Contains(code, StringComparison.Ordinal))
            { continue; }
            throw new Exception("Task-i64 timer validation accepted " + literal);
        }

        string channelSource = File.ReadAllText("examples/task-i64-channel.atto");
        string criticalSource = File.ReadAllText("examples/task-i64-critical.atto");
        _ = CriticalTaskI64Source.Check(criticalSource);
        _ = CriticalTaskI64Source.Check(criticalSource.Replace(
            "set item <- item + 2;\n    }\n    return item;",
            "return item + 2;\n    }", StringComparison.Ordinal));
        foreach (var (bad, diagnostic) in new[]
        {
            (criticalSource.Replace("critical gate", "critical foreign", StringComparison.Ordinal), "E_LOCK_DOMAIN"),
            (criticalSource.Replace("set item <- item + 2;", "await sleep(1ms);", StringComparison.Ordinal), "E_GUARD_SUSPEND"),
            (criticalSource.Replace("set item <- item + 2;", "rt cooperate;", StringComparison.Ordinal), "E_GUARD_SUSPEND"),
            (criticalSource.Replace("set item <- item + 2;", "critical gate {}", StringComparison.Ordinal), "E_GUARD_REENTRANT"),
            (criticalSource.Replace("set item <- item + 2;", "set item <- gate;", StringComparison.Ordinal), "E_GUARD_ESCAPE"),
            (criticalSource.Replace("pub suspends fnc", "pub fnc", StringComparison.Ordinal), "E_AWAIT_EFFECT"),
        })
        {
            try { _ = CriticalTaskI64Source.Check(bad); }
            catch (FormatException error) when (error.Message.Contains(diagnostic, StringComparison.Ordinal)) { continue; }
            throw new Exception("Unchecked critical program or missing diagnostic: " + diagnostic);
        }
        var channel = ChannelTaskI64Source.Check(channelSource);
        string rendezvousSource = File.ReadAllText("examples/task-i64-rendezvous.atto");
        _ = ChannelTaskI64Source.Check(rendezvousSource);
        string selectSource = File.ReadAllText("examples/task-i64-select.atto");
        _ = ChannelTaskI64Source.Check(selectSource);
        foreach (var rejected in new[]
        {
            selectSource.Replace("await pending;", "await pending; val int duplicate = await pending;",
                StringComparison.Ordinal),
            selectSource.Replace("val int first = await pending;", "", StringComparison.Ordinal),
            selectSource.Replace("= select {", "= nb select {", StringComparison.Ordinal),
            selectSource.Replace("when readch values", "when readch foreign", StringComparison.Ordinal),
            selectSource.Replace("-> received", "-> suspend()", StringComparison.Ordinal),
            selectSource.Replace("-> received,", "-> received, default: -> 0,", StringComparison.Ordinal)
        })
        {
            try { _ = ChannelTaskI64Source.Check(rejected); }
            catch (FormatException) { continue; }
            throw new Exception("Unchecked scalar select was admitted");
        }
        string futuresSource = File.ReadAllText("examples/task-i64-channel-futures.atto");
        _ = ChannelTaskI64Source.Check(futuresSource);
        foreach (var rejected in new[]
        {
            futuresSource.Replace("await pending_write;", "", StringComparison.Ordinal),
            futuresSource.Replace("await pending_write;", "await pending_write; await pending_write;", StringComparison.Ordinal),
            futuresSource.Replace("await pending_write;", "await pending_read;", StringComparison.Ordinal),
            futuresSource.Replace("await pending_read", "await pending_write", StringComparison.Ordinal),
            futuresSource.Replace("Future<int> pending_read", "Future<void> pending_read", StringComparison.Ordinal)
        })
        {
            try { _ = ChannelTaskI64Source.Check(rejected); }
            catch (FormatException) { continue; }
            throw new Exception("Unchecked channel Future was admitted");
        }
        foreach (var rejected in new[]
        {
            channelSource.Replace("new<int>(1)", "new<int>(-1)", StringComparison.Ordinal),
            channelSource.Replace("new<int>(1)", "new<int>(65)", StringComparison.Ordinal),
            channelSource.Replace("writech values, 22;", "writech foreign, 22;", StringComparison.Ordinal),
            channelSource.Replace("values >> val first;", "", StringComparison.Ordinal),
            channelSource.Replace("return first +", "return unknown +", StringComparison.Ordinal),
            channelSource.Replace("await sender", "await values", StringComparison.Ordinal),
            channelSource.Replace("pub suspends", "pub", StringComparison.Ordinal)
        })
        {
            try { _ = ChannelTaskI64Source.Check(rejected); }
            catch (FormatException) { continue; }
            throw new Exception("Unchecked channel program was admitted");
        }

        string iteratorSource = File.ReadAllText("examples/async-iterator-i64.atto");
        var iterator = AsyncIteratorI64Source.Check(iteratorSource);
        _ = AsyncIteratorI64Source.Check(File.ReadAllText("examples/async-iterator-i64-exhaustion.atto"));
        foreach (var invalid in new[]
        {
            iteratorSource.Replace("yield first;", "yield* first;", StringComparison.Ordinal),
            iteratorSource.Replace("yield first;", "yield captured;", StringComparison.Ordinal),
            iteratorSource.Replace("await stream.next()", "await foreign.next()", StringComparison.Ordinal),
            iteratorSource.Replace("await stream.next()", "stream.next()", StringComparison.Ordinal),
            iteratorSource.Replace("first.value.unwrap()", "first.value", StringComparison.Ordinal),
            iteratorSource.Replace("pub suspends fnc", "pub fnc", StringComparison.Ordinal)
        })
        {
            try { _ = AsyncIteratorI64Source.Check(invalid); }
            catch (FormatException) { continue; }
            throw new Exception("Unverified iterator program was admitted");
        }

        string udpSource = File.ReadAllText("examples/task-i64-udp.atto");
        var udp = UdpTaskI64Source.Check(udpSource);
        foreach (var invalid in new[]
        {
            udpSource.Replace("127.0.0.1", "127.0.0.2", StringComparison.Ordinal),
            udpSource.Replace("0);", "4321);", StringComparison.Ordinal),
            udpSource.Replace("recv_from(4)", "recv_from(65508)", StringComparison.Ordinal),
            udpSource.Replace("await socket.recv_from", "socket.recv_from", StringComparison.Ordinal),
            udpSource.Replace("packet.source_port()", "12", StringComparison.Ordinal),
            udpSource.Replace("return 38;", "return socket;", StringComparison.Ordinal),
            udpSource.Replace("await socket.close();", "", StringComparison.Ordinal)
        })
        {
            try { _ = UdpTaskI64Source.Check(invalid); }
            catch (FormatException) { continue; }
            throw new Exception("Unverified UDP Task-i64 program was admitted");
        }

        var dir = Path.Combine(Path.GetTempPath(), "ores-task-ir-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            string path = Path.Combine(dir, "OresGenerated.dll");
            CilEmitter.EmitTaskI64Library(program, path);
            byte[] first = File.ReadAllBytes(path);
            string scalarPath = Path.Combine(dir, "scalar.dll");
            CilEmitter.EmitLibrary(program.Producer, scalarPath);
            using (var assembly = AssemblyDefinition.ReadAssembly(path))
            {
                using var scalar = AssemblyDefinition.ReadAssembly(scalarPath);
                if (assembly.MainModule.Mvid == scalar.MainModule.Mvid)
                    throw new Exception("Task producer ABI reused scalar module identity");
                var method = assembly.MainModule.Types.Single(t => t.Name == "OresProgram")
                    .Methods.Single(m => m.Name == "RunTaskI64Producer");
                if (CilReferenceEvaluator.Evaluate(method) != 42 ||
                    !method.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Mul_Ovf))
                    throw new Exception("Task-i64 source did not lower to executable checked producer CIL");
            }
            CilEmitter.EmitTaskI64Library(program, path);
            if (!File.ReadAllBytes(path).SequenceEqual(first))
                throw new Exception("Task-i64 CIL is nondeterministic");
            string scheduledPath = Path.Combine(dir, "scheduled.dll");
            CilEmitter.EmitTaskI64Library(cooperative, scheduledPath);
            using var scheduled = AssemblyDefinition.ReadAssembly(scheduledPath);
            var step = scheduled.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single();
            if (step.Name != "RunTaskI64Step" ||
                step.Parameters.Count != 2 ||
                step.Parameters[1].ParameterType is not ByReferenceType ||
                !step.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Stind_I8))
                throw new Exception("Cooperative Task-i64 did not emit its scalar-frame step ABI");

            string timedPath = Path.Combine(dir, "timed.dll");
            CilEmitter.EmitTaskI64Library(timed, timedPath);
            using var timedAssembly = AssemblyDefinition.ReadAssembly(timedPath);
            var timedStep = timedAssembly.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single();
            if (timedStep.Name != "RunTimedTaskI64Step" || timedStep.Parameters.Count != 3 ||
                !timedStep.Parameters[2].IsOut ||
                timedStep.Parameters[2].ParameterType is not ByReferenceType { ElementType.MetadataType: MetadataType.UInt64 } ||
                !timedStep.Body.Instructions.Any(i =>
                    i.OpCode.Code == Mono.Cecil.Cil.Code.Ldc_I8 && (long)i.Operand == 15_000_000L))
                throw new Exception("Timed Task-i64 did not emit its exact unsigned delay ABI");

            string channelPath = Path.Combine(dir, "channel.dll");
            CilEmitter.EmitChannelTaskI64Library(channel, channelPath);
            using var channelAssembly = AssemblyDefinition.ReadAssembly(channelPath);
            var channelStep = channelAssembly.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single();
            if (channelStep.Name != "RunChannelTaskI64Step" || channelStep.Parameters.Count != 3 ||
                channelStep.Parameters[1].ParameterType is not ArrayType { ElementType.MetadataType: MetadataType.Int64 } ||
                !channelStep.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Ldelem_I8) ||
                !channelStep.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Add_Ovf))
                throw new Exception("Channel Task-i64 did not emit persisted reads and checked arithmetic");

            string iteratorPath = Path.Combine(dir, "iterator.dll");
            CilEmitter.EmitAsyncIteratorI64Library(iterator, iteratorPath);
            using var iteratorAssembly = AssemblyDefinition.ReadAssembly(iteratorPath);
            var iteratorStep = iteratorAssembly.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single();
            if (iteratorStep.Name != "RunAsyncIteratorI64Step" ||
                !iteratorStep.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Throw) ||
                !iteratorStep.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Add_Ovf) ||
                !iteratorStep.Body.Instructions.Any(i =>
                    i.OpCode.Code == Mono.Cecil.Cil.Code.Ldc_I8 && (long)i.Operand == 1_000_000L))
                throw new Exception("Iterator CIL lost checked unwrap, arithmetic or the timer operand");

            string udpPath = Path.Combine(dir, "udp.dll");
            CilEmitter.EmitUdpTaskI64Library(udp, udpPath);
            using var udpAssembly = AssemblyDefinition.ReadAssembly(udpPath);
            var udpStep = udpAssembly.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single();
            if (udpStep.Name != "RunUdpTaskI64Step" ||
                udpStep.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Call) ||
                !udpStep.Body.Instructions.Any(i => i.OpCode.Code == Mono.Cecil.Cil.Code.Add_Ovf) ||
                !udpStep.Body.Instructions.Any(i =>
                    i.OpCode.Code == Mono.Cecil.Cil.Code.Ldc_I8 && (long)i.Operand == 5_000_000L))
                throw new Exception("UDP CIL lost checked arithmetic or the scheduler-owned timer operand");
        }
        finally { Directory.Delete(dir, recursive: true); }

        foreach (var trivia in new[] { "/* a /* b */ c */", "// gap\r", "// gap\u2028" })
            _ = TaskI64Source.Check(Source.Replace("task {", "task " + trivia + " {", StringComparison.Ordinal));
        _ = TaskI64Source.Check(Source.Replace("const Future", "let Future", StringComparison.Ordinal));
        foreach (var invalid in new[] {
            CanonicalSource.Replace("susp ", "", StringComparison.Ordinal),
            CanonicalSource.Replace("susp ", "async ", StringComparison.Ordinal),
            CanonicalSource.Replace("Future<int> f", "Future<int> sync", StringComparison.Ordinal).Replace("await f", "await sync", StringComparison.Ordinal),
            CanonicalSource.Replace("val Future", "const Future", StringComparison.Ordinal),
            CanonicalSource.Replace("= task<int>", "= sync task<int>", StringComparison.Ordinal),
            CanonicalSource.Replace("task<int>", "task<bool>", StringComparison.Ordinal),
            StdAwaitSource.Replace("std.await", "std.await()", StringComparison.Ordinal),
            StdAwaitSource.Replace("std.await", "std.await2", StringComparison.Ordinal),
            StdAwaitSource.Replace("f |> std.await", "other |> std.await", StringComparison.Ordinal),
            StdAwaitSource.Replace("f |> std.await", "f |> std.await |> std.await", StringComparison.Ordinal),
            StdAwaitSource.Replace("f |> std.await", "f |> std.await(1, 2)", StringComparison.Ordinal),
            StdAwaitSource.Replace("f |> std.await", "f | std.await", StringComparison.Ordinal),
            StdAwaitSource.Replace("f |> std.await", "f |> evil.await", StringComparison.Ordinal),

            Source.Replace("Future<int>", "Future<bool>", StringComparison.Ordinal),
            Source.Replace("return 6 * 7;", "rt cooperate; return 6 * 7;", StringComparison.Ordinal),
            CanonicalSource.Replace("^ 6 * 7;", "val int x = 42; return x;", StringComparison.Ordinal),
            CanonicalSource.Replace("^ 6 * 7;",
                string.Concat(Enumerable.Repeat("rt cooperate; ", 17)) + "return 42;",
                StringComparison.Ordinal),
            Source.Replace("6 * 7", "captured", StringComparison.Ordinal),
            Source.Replace("6 * 7", "await other", StringComparison.Ordinal),
            Source.Replace("6 * 7", "task {return 42;}", StringComparison.Ordinal),
            Source.Replace("from_task", "new", StringComparison.Ordinal),
            Source.Replace("return await f", "return await other", StringComparison.Ordinal),
            Source.Replace("fnc main", "fnc worker", StringComparison.Ordinal),
            Source.Replace("6 * 7", "self.value", StringComparison.Ordinal),
            Source.Replace("6 * 7", "rt borrow value", StringComparison.Ordinal),
            Source + " // \ud800", Source + " /* \0 */", Source + " fnc other():int{return 1;}"
        })
        {
            try { _ = TaskI64Source.Check(invalid); }
            catch (FormatException) { continue; }
            throw new Exception("Unsupported Task-i64 source was admitted");
        }
        // Shipping parser must remain closed even for the opt-in positive.
        try { _ = OresParser.Parse(Source); }
        catch (FormatException) { return; }
        throw new Exception("Task-i64 experimental profile leaked into shipping scalar parser");
    }
}

using Ores.Net.Compiler;
using Ores.Net.Runtime;
using Mono.Cecil;
using Mono.Cecil.Cil;

internal static class OptionResultTrapAdmissionTests
{
    private const string Diagnostic =
        "Option/Result/trap requires verified tagged-sum CIL and NativeAOT guest-control lowering";

    // This corpus is the exact shared nine-case .atto acceptance set, not a
    // copied text interpretation. A rejected case is NOT a runtime parity pass.
    private static void VerifyCanonicalSourceAdmission()
    {
        string[] names =
        [
            "01-some-int.atto", "02-some-result-ok.atto",
            "03-some-result-err.atto", "04-some-none.atto",
            "05-ordinary-throw.atto", "06-panic-bypass.atto",
            "07-exactly-once.atto", "08-type-mismatch.atto",
            "09-result-is-not-throw.atto"
        ];
        string[] blobs =
        [
            "a83015bcbc66ed075440fc15972f6933189c2eee",
            "f2c4eb66f37ad239cc06b05f4be9aa8cac4712f5",
            "3930a526cc7f1c94005354f1f4d94327d7106069",
            "cb60075bf1ae15e86ff8013878f5da669269e610",
            "1f3e6b694b3147a63a2528052cf5ed7c0b7a1a59",
            "1e1247eb310efea99a6a28aa8fd7013e76e98e7e",
            "af0d97a1df81ad879529983b21ea2fb5da52824e",
            "740eb4a196f450ba834918b9fb1c41338177e46f",
            "fcc43cbc495b90b642c4881ae79f5d4a75a58258"
        ];
        for (int i = 0; i < names.Length; i++)
        {
            var raw = File.ReadAllBytes(Path.Combine(
                AppContext.BaseDirectory, "caller-trap-parity", names[i]));
            byte[] header = System.Text.Encoding.ASCII.GetBytes(
                "blob " + raw.Length + "\0");
            using var digest = System.Security.Cryptography.IncrementalHash.CreateHash(
                System.Security.Cryptography.HashAlgorithmName.SHA1);
            digest.AppendData(header);
            digest.AppendData(raw);
            string actual = Convert.ToHexString(digest.GetHashAndReset()).ToLowerInvariant();
            if (actual != blobs[i])
                throw new Exception("Canonical Atto caller-trap guest was modified: " + names[i]);

            string source = System.Text.Encoding.UTF8.GetString(raw);
            // Keep pinned v1 bytes unchanged. Case 04 intentionally expects
            // the superseded direct Option preservation type, now a denial.
            if (i is 3 or 6 or 7)
            {
                RejectStructured(source, i == 6 ? "Undefined" : "Local initializer has wrong type");
                continue;
            }
            _ = OresStructuredCfgLowering.LowerModule(source);
        }
    }

    private static void RejectStructured(string source, string diagnostic)
    {
        try { _ = OresStructuredCfgLowering.LowerModule(source); }
        catch (FormatException error) when (error.Message.Contains(diagnostic, StringComparison.Ordinal)) { return; }
        throw new Exception("Structured CIL failed to reject source with the expected diagnostic: " + source);
    }

    private static void VerifyCanonicalBangLexicalBoundaries()
    {
        // Source-only 18-case Atto spec #146 corpus. NativeAOT exception
        // guest behavior is NOT implemented; valid effects must fail closed.
        string[] canonical =
        [
            "trap! parse_id(\"42\")",
            "throw! Error(\"bad\")", "raise! Error(\"bad\")",
            "panic! Error(\"bad\")"
        ];
        foreach (string expression in canonical)
        {
            string source = "fnc main():int{return " + expression + ";}";
            try { _ = OresParser.Parse(source); }
            catch (FormatException error) when (
                error.Message.Contains("EXCEPTION_BANG_BACKEND_UNSUPPORTED", StringComparison.Ordinal))
            {
                continue;
            }
            throw new Exception("Unverified bang guest was accepted: " + expression);
        }
        foreach (string expression in new[] { "trap!parse_id(\"42\")", "throw!Error(\"bad\")" })
        {
            string source = "fnc main():int{return " + expression + ";}";
            foreach (Action parse in new Action[] {
                () => OresParser.Parse(source), () => OresStructuredParser.Parse(source) })
            {
                try { parse(); }
                catch (FormatException error) when (
                    error.Message.Contains("E_BANG_KEYWORD_WHITESPACE", StringComparison.Ordinal))
                { continue; }
                throw new Exception("Missing compact bang diagnostic: " + expression);
            }
        }
        string[] notExceptionBang =
        [
            "trap parse_id(\"42\")", "throw Error(\"bad\")",
            "raise Error(\"bad\")", "panic Error(\"bad\")",
            "trap !ready", "trap!=next", "trap!eq next",
            "trapped! parse_id()", "copy! owned"
        ];
        foreach (string expression in notExceptionBang)
        {
            try { _ = OresParser.Parse("fnc main():int{return " + expression + ";}"); }
            catch (FormatException error)
            {
                if (error.Message.Contains("EXCEPTION_BANG_BACKEND_UNSUPPORTED", StringComparison.Ordinal))
                    throw new Exception("False exceptional-bang detection: " + expression, error);
            }
        }
        string[] trivia =
        [
            "fnc main():int{return 7;} // trap! throw! raise! panic!",
            "fnc main():int{/* trap! throw! raise! panic! */return 7;}",
            "fnc main():int{return \"trap! throw! raise! panic!\";}"
        ];
        foreach (string source in trivia)
        {
            try { _ = OresParser.Parse(source); }
            catch (FormatException error)
            {
                if (error.Message.Contains("EXCEPTION_BANG_BACKEND_UNSUPPORTED", StringComparison.Ordinal))
                    throw new Exception("Comment or string was reclassified as guest control", error);
            }
        }
    }

    private static void VerifyV2StatusAndLayout()
    {
        const string source = """
            pub fnc main(): int {
              val Option<int> some = Some(42);
              val Option<int> none = None;
              val bool a = (trap! some).is_ok();
              val bool b = (trap some).is_err();
              val bool c = (trap! none).is_ok();
              val bool d = (trap none).is_err();
              return a ? (b ? 1 : (c ? 2 : (d ? 42 : 3))) : 4;
            }
            """;
        var module = OresStructuredCfgLowering.LowerModule(source);
        if (module.Helpers.Count != 0 || module.Main.Blocks.SelectMany(b => b.Instructions)
            .Any(op => op.Opcode is CfgOpcode.TrapCall or CfgOpcode.TrapNormalizeOption
                or CfgOpcode.ResultOk or CfgOpcode.ResultOkOption or CfgOpcode.ResultIsOk or CfgOpcode.ResultIsErr))
            throw new Exception("Status-only projection materialized a Result or trap helper");
        if (CfgReferenceEvaluator.Evaluate(module.Main) != 42)
            throw new Exception("Direct SSA status query returned wrong value");

        string folder = Path.Combine(Path.GetTempPath(), "atto-trap-status-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        try
        {
            string output = Path.Combine(folder, "OresGenerated.dll");
            CilEmitter.EmitLibrary(module, output);
            using var assembly = AssemblyDefinition.ReadAssembly(output);
            var run = assembly.MainModule.Types.Single(t =>
                t.FullName == "Oreslang.Generated.OresProgram").Methods.Single(m => m.Name == "Run");
            if (run.Body.ExceptionHandlers.Count != 0 ||
                run.Body.Instructions.Any(i => i.OpCode.Code is Code.Call or Code.Callvirt or Code.Newobj
                    or Code.Box or Code.Newarr))
                throw new Exception("Scalar status-only CIL unexpectedly contains a call/allocation or trap region");
        }
        finally { Directory.Delete(folder, recursive: true); }

        var first = GuestResults.NormalizeTrapOption(false, long.MinValue);
        var second = GuestResults.NormalizeTrapOption(false, long.MaxValue);
        var e1 = GuestResults.UnwrapErr(first);
        var e2 = GuestResults.UnwrapErr(second);
        if (!GuestResults.IsErr(first) || e1.Name != "OptionAbsentError" ||
            ReferenceEquals(e1,e2) || ReferenceEquals(e1,GuestResults.CreateError(e1.Message)))
            throw new Exception("Absence nominal identity must remain distinct");
        foreach (long value in new[] { long.MinValue, -1L, 0L, 1L, long.MaxValue })
        {
            var some = GuestResults.NormalizeTrapOption(true, value);
            if (!GuestResults.IsOk(some) || GuestResults.Unwrap(some) != value)
                throw new Exception("Normalized Some lost payload bits");
        }
        var preserved = GuestResults.OkOption(false, 0);
        if (!GuestResults.IsOk(preserved) || GuestResults.UnwrapOptionTag(preserved))
            throw new Exception("Explicit Ok(None) must remain successful");

        // An escaping direct Option requires the dedicated normalization op.
        var escaping = OresStructuredCfgLowering.LowerModule(
            "pub fnc main():int{val Option<int> x=Some(42);val Result<int,Error> r=trap! x;return r.unwrap();}");
        if (!escaping.Helpers.SelectMany(h => h.Blocks).SelectMany(b => b.Instructions)
            .Any(op => op.Opcode == CfgOpcode.TrapNormalizeOption))
            throw new Exception("Escaping Option trap bypassed typed normalization");
    }

    public static void Run()
    {
        VerifyCanonicalBangLexicalBoundaries();
        VerifyCanonicalSourceAdmission();
        VerifyV2StatusAndLayout();
        // Bang exceptional control is reserved and must never reach scalar
        // NativeAOT lowering via a renamed identifier or host exception.
        foreach (var op in new[] { "trap!", "throw!", "raise!", "panic!" })
        {
            string source = $"fnc main():int{{{op} value; return 7;}}";
            try { _ = OresParser.Parse(source); }
            catch (FormatException error) when (
                error.Message.Contains("EXCEPTION_BANG_BACKEND_UNSUPPORTED", StringComparison.Ordinal))
            {
                continue;
            }
            throw new Exception("Unverified exceptional-control bang reached scalar CIL: " + op);
        }




        // 12 genuine source spellings, none of which may be lowered as an
        // untyped scalar, or falsely counted as a semantic negative pass.
        string[] unimplemented =
        [
            "fnc main():Option<int>{return Some(7);}",
            "fnc main():Option<int>{return None;}",
            "fnc main():Result<int,String>{return Ok(7);}",
            "fnc main():Result<int,String>{return Err(\"bad\");}",
            "trap fnc main():int{return 7;}",
            "fnc main():int{return Some(7);}",
            "fnc main():int{return Ok(7);}",
            "fnc main():int{return Err(7);}",
            "fnc main():int{return None;}",
            "fnc main():int{return Option(7);}",
            "fnc main():int{return Result(7);}",
            "fnc main():int{return 7;} trap"
        ];
        foreach (var source in unimplemented)
        {
            try { _ = OresParser.Parse(source); }
            catch (FormatException error) when
                (error.Message.Contains(Diagnostic, StringComparison.Ordinal))
            {
                continue;
            }
            throw new Exception("Scalar CIL admitted or misclassified tagged source: " + source);
        }

        // The flattened scalar frontend remains independent. The module
        // compiler admits verified Result shapes and rejects unsupported ABIs.
        var rejected = new (string Source, string Diagnostic)[]
        {
            ("fnc main():int{return Ok(7);}", "Return value does not match function result type"),
            ("fnc main():int{return Err(7);}", "Err requires a contextual Result success type"),
            ("fnc main():int{return Result(7);}", "E_CORE_TYPE_LOWERING_UNSUPPORTED"),
            ("fnc main():int{val Result<int,int> x=Ok(7);return 7;}", "E_RESULT_ERROR_ABI_UNSUPPORTED"),
            ("fnc main():int{return trap true;}", "E_TRAP_PAYLOAD_UNSUPPORTED"),
            ("trap fnc main():int{return 7;}", "main must have signature ():int"),
            ("fnc main():int{val Option<int> outcome=trap Some(7);return 7;}", "Local initializer has wrong type"),
            ("fnc main():int{val Result<int,String> outcome=Err(7);return 7;}", "Err payload does not match"),
            ("fnc main():int{val Option<Result<int,String>> outcome=trap checked();return 7;}", "E_OPTION_I64_ONLY")
        };
        foreach (var item in rejected) RejectStructured(item.Source, item.Diagnostic);

        string sharedSource = File.ReadAllText(Path.Combine(
            AppContext.BaseDirectory, "trap-three-backend-target.atto"));
        _ = OresStructuredCfgLowering.LowerModule(sharedSource);

        // Reconcile with the experimental closed Option<int> path, rather
        // than applying a broad token deny that would invalidate its typed
        // Option tag and payload SSA proof.
        var closedOption = OresStructuredParser.Parse(
            "pub fnc main():int{val Option<int> x=Some(42);return x.unwrap_or(0);}");
        if (closedOption.Body.Count == 0)
            throw new Exception("Structured CIL lost verified closed Option<int> admission");
        foreach (var source in new[]
        {
            "fnc main():int{return 7;} // Result Ok Err trap",
            "fnc main():int{return 7;} /* Result /* Ok Err */ trap */",
            "fnc main():int{return 7;} // ResultValue Okapi ErrorCode"
        })
        {
            if (OresStructuredParser.Parse(source).Body.Count != 1)
                throw new Exception("Structured lexer treated ADT source trivia as executable code");
        }
        try
        {
            _ = OresStructuredParser.Parse("fnc main():int{return ResultValue;}");
            throw new Exception("Unsupported scalar name was unexpectedly admitted");
        }
        catch (FormatException error) when (
            !error.Message.Contains(Diagnostic, StringComparison.Ordinal))
        {
            // Correct: a longer identifier is not a reserved ADT token.
        }

        // Linked admission must enforce the same tagged layouts after import discovery.
        string linkedRoot = Path.Combine(Path.GetTempPath(),
            "atto-linked-adt-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(linkedRoot);
        string linkedEntrypoint = Path.Combine(linkedRoot, "main.atto");
        try
        {
            foreach (var entry in rejected)
            {
                File.WriteAllText(linkedEntrypoint, entry.Source);
                try { _ = OresSourceModuleCompiler.Compile(linkedEntrypoint, new[] { linkedRoot }); }
                catch (FormatException error) when (error.Message.Contains(entry.Diagnostic, StringComparison.Ordinal) || error.Message.Contains("E_CORE_TYPE_LOWERING_UNSUPPORTED", StringComparison.Ordinal) || error.Message.Contains("E_LINKED_GUEST_EFFECT_UNSUPPORTED", StringComparison.Ordinal))
                {
                    continue;
                }
                throw new Exception("Linked CIL admitted unsupported ADT syntax: " + entry.Source);
            }
            File.WriteAllText(linkedEntrypoint,
                "pub fnc main():int { val Option<int> x = Some(42); return x.unwrap_or(0); }");
            _ = OresSourceModuleCompiler.Compile(linkedEntrypoint, new[] { linkedRoot });
            File.WriteAllText(linkedEntrypoint,
                "pub fnc main():int { return 42; } /* Result /* trap */ Ok Err */");
            _ = OresSourceModuleCompiler.Compile(linkedEntrypoint, new[] { linkedRoot });

            // Canonical .atto import discovery and explicit legacy migration.
            // Chapter 9 requires .atto selection even beside a legacy twin.
            File.WriteAllText(linkedEntrypoint,
                "import fnc answer from \"./answer\"; pub fnc main():int { return answer(); }");
            string canonicalAnswer = Path.Combine(linkedRoot, "answer.atto");
            string legacyAnswer = Path.Combine(linkedRoot, "answer.ores");
            const string answerSource = "pub fnc answer():int { return 42; }";
            File.WriteAllText(canonicalAnswer, answerSource);
            if (OresSourceModuleCompiler.Compile(linkedEntrypoint,
                new[] { linkedRoot }).Sources.Count != 2)
                throw new Exception("Canonical .atto import did not resolve two exact source units");
            File.WriteAllText(legacyAnswer, "pub fnc answer():int { return 7; }");
            var twin = OresSourceModuleCompiler.Compile(linkedEntrypoint, new[] { linkedRoot });
            if (!twin.Sources.Any(unit => unit.Path.EndsWith("answer.atto", StringComparison.Ordinal)) ||
                twin.Sources.Any(unit => unit.Path.EndsWith("answer.ores", StringComparison.Ordinal)))
                throw new Exception("Canonical unsuffixed import did not select its .atto source");
            File.Delete(canonicalAnswer);
            if (!OperatingSystem.IsWindows())
            {
                // A dangling canonical path remains a failed source admission.
                File.CreateSymbolicLink(canonicalAnswer,
                    Path.Combine(linkedRoot, "nonexistent-answer.atto"));
                RequireCanonicalMissing();
                File.Delete(canonicalAnswer);
            }
            RequireCanonicalMissing();
            File.WriteAllText(linkedEntrypoint,
                "import fnc answer from \"./answer.ores\"; pub fnc main():int { return answer(); }");
            if (OresSourceModuleCompiler.Compile(linkedEntrypoint, new[] { linkedRoot }).Sources.Count != 2)
                throw new Exception("Explicit legacy .ores import compatibility was lost");

            void RequireCanonicalMissing()
            {
                try { _ = OresSourceModuleCompiler.Compile(linkedEntrypoint, new[] { linkedRoot }); }
                catch (FormatException error) when (error.Message.Contains("Source import is missing", StringComparison.Ordinal) ||
                    error.Message.Contains("Symlink/reparse", StringComparison.Ordinal)) { return; }
                throw new Exception("Canonical missing or dangling source fell back to .ores");
            }
        }
        finally
        {
            Directory.Delete(linkedRoot, recursive: true);
        }

        // The lexer must not treat words in source trivia as code.
        foreach (var source in new[]
        {
            "fnc main():int{return 7;} // Option Result Some None Ok Err trap",
            "fnc main():int{return 7;} /* Option Result Some None Ok Err trap */",
            "fnc main():int{return 7;} /* Option /* Result trap */ Some */",
            "fnc main():int{return 7;} // Result\r",
            "fnc main():int{return 7;} // trap\u2028"
        })
        {
            if (OresParser.Parse(source) is not Literal { Value: 7 })
                throw new Exception("Comment-only tagged keyword altered scalar source");
        }
        // Keywords in longer identifiers are distinct tokens, not matched
        // by substring. The ordinary scalar name validator still rejects them.
        try { _ = OresParser.Parse("fnc main():int{return OptionValue;}"); }
        catch (FormatException error) when
            (!error.Message.Contains(Diagnostic, StringComparison.Ordinal))
        {
            return;
        }
        throw new Exception("Substring of Option was incorrectly treated as reserved ADT keyword");
    }
}

using Ores.Net.Compiler;
using System.Text.Json;

internal static class ValueBoundaryTests
{
    public static void Run()
    {
        const string control = "pub fnc main():int{return (5+3)*7-14;}";
        _ = OresParser.Parse(control);
        _ = OresStructuredParser.Parse(control);
        var path = Path.Combine(AppContext.BaseDirectory, "value-boundary-rejections.json");
        var cases = JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(path))
            ?? throw new Exception("Missing boundary corpus");
        if (cases.Count != 15) throw new Exception("Incomplete boundary corpus");
        foreach (var (name, source) in cases)
        {
            Reject(() => { _ = OresParser.Parse(source); }, name + "/shipping");
            Reject(() => { _ = OresStructuredParser.Parse(source); }, name + "/structured");
        }
        var taskPath = Path.Combine(AppContext.BaseDirectory, "cpu-gpu-task-unsupported-v2.json");
        var taskCases = JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(taskPath))
            ?? throw new Exception("Missing CPU/GPU task v2 corpus");
        if (taskCases.Count != 10) throw new Exception("Incomplete CPU/GPU task v2 corpus");
        foreach (var (name, source) in taskCases)
        {
            Reject(() => { _ = OresParser.Parse(source); }, name + "/task-v2/shipping");
            Reject(() => { _ = OresStructuredParser.Parse(source); }, name + "/task-v2/structured");
        }
        // Remaining source-distinct cases from legacy CPU/GPU/nb v1 (#125).
        // Preserve the current Task v2 syntax and static-select admission.
        var legacyRegionCases = new (string Name, string Source, string Keyword)[]
        {
            ("nb-cpu-future", "pub fnc main():int{return nb cpu { 42 };}", "nb"),
            ("nb-gpu-future", "pub fnc main():int{return nb gpu { 42 };}", "nb"),
            ("cpu-gpu-nested", "pub fnc main():int{return cpu { gpu { 42 } };}", "cpu"),
            ("gpu-cpu-nested", "pub fnc main():int{return gpu { cpu { 42 } };}", "gpu"),
            ("nb-mixed-nested", "pub fnc main():int{return nb cpu { nb gpu { 42 } };}", "nb"),
            ("empty-gpu-value", "pub fnc main():int{return gpu {};}", "gpu"),
            ("empty-nb-gpu-value", "pub fnc main():int{return nb gpu {};}", "nb")
        };
        foreach (var (name, source, keyword) in legacyRegionCases)
        {
            if (taskCases.Values.Contains(source, StringComparer.Ordinal))
                throw new Exception(name + ": duplicate v2 source");
            RejectLegacyRegion(() => { _ = OresParser.Parse(source); }, name + "/shipping", keyword);
            RejectLegacyRegion(() => { _ = OresStructuredParser.Parse(source); }, name + "/structured", keyword);
        }
        const string ignoredRegions = "pub fnc main():int{return 42;} // cpu gpu nb";
        _ = OresParser.Parse(ignoredRegions);
        _ = OresStructuredParser.Parse(ignoredRegions);
        Console.WriteLine("GPU_LEGACY_REGION_CASES=7 FRONTEND_REJECTIONS=14 COMMENT_CONTROLS=2");
        // Restore the exact local v1 source spellings from the older branch.
        // Use the current Task-v2 diagnostic and preserve static-select admission.
        const string legacyIgnored = "fnc main():int{return 42;} // cpu gpu nb";
        _ = OresParser.Parse(legacyIgnored);
        _ = OresStructuredParser.Parse(legacyIgnored);
        var legacyLocalDomains = new (string Name, string Source, string Keyword)[]
        {
            ("cpu expression", "fnc main():int{return cpu { 1 };}", "cpu"),
            ("gpu expression", "fnc main():int{return gpu { 1 };}", "gpu"),
            ("nested cpu-gpu", "fnc main():int{return cpu { gpu { 1 } };}", "cpu"),
            ("nested gpu-cpu-gpu", "fnc main():int{return gpu { cpu { gpu { 1 } } };}", "gpu"),
            ("nb gpu", "fnc main():int{return nb gpu { 1 };}", "nb"),
            ("nb cpu", "fnc main():int{return nb cpu { 1 };}", "nb"),
            ("reserved identifier", "fnc main():int{return gpu;}", "gpu")
        };
        foreach (var (name, source, keyword) in legacyLocalDomains)
        {
            RejectLegacyRegion(() => { _ = OresParser.Parse(source); }, name + "/shipping", keyword);
            RejectLegacyRegion(() => { _ = OresStructuredParser.Parse(source); }, name + "/structured", keyword);
        }
        Console.WriteLine("GPU_LEGACY_LOCAL_CASES=7 FRONTEND_REJECTIONS=14 COMMENT_CONTROLS=2");
        // Stronger than generic parse failure: ordinary borrowed task
        // captures must stop at the contextual Task boundary until there
        // is a typed Send/Sync/loan and physical-quiescence lowering.
        var borrowCases = new Dictionary<string, string>
        {
            ["shared-borrow"] = "pub fnc main(int owner):int{return task { return rt borrow owner; };}",
            ["exclusive-borrow"] = "pub fnc main(int owner):int{return task { return rt mut borrow owner; };}",
            ["nested-borrow"] = "pub fnc main(int owner):int{return task { return task { return rt borrow owner; }; };}",
            ["task-comment-line"] = "pub fnc main(int owner):int{return task // hidden boundary\n { return rt borrow owner; };}",
            ["task-comment-block"] = "pub fnc main(int owner):int{return task /* comment */ { return rt borrow owner; };}",
            ["task-comment-nested"] = "pub fnc main(int owner):int{return task /* outer /* inner */ outer */ { return rt borrow owner; };}",
            ["task-multiline"] = "pub fnc main(int owner):int{return task \n { return rt borrow owner; };}",
            ["classic-for-init-borrow"] = "pub fnc main(int owner):int{return task { for (val loop = rt borrow owner; false; ) {} return 0; };}"
        };
        foreach (var (name, source) in borrowCases)
        {
            RejectTaskBorrow(() => { _ = OresParser.Parse(source); }, name + "/shipping");
            RejectTaskBorrow(() => { _ = OresStructuredParser.Parse(source); }, name + "/structured");
        }
        // quantum is reserved with cpu/gpu in every source position and must
        // fail at execution-domain admission, not as an unbound name.
        var domainCases = new Dictionary<string, string>
        {
            ["quantum-block"] = "define pub fnc main() : int { return quantum { 40 + 2 }; }",
            ["quantum-function"] = "define pub fnc quantum() : int { return 42; }",
            ["quantum-local"] = "define pub fnc main() : int { let int quantum = 2; return quantum; }",
            ["quantum-modifier"] = "define pub quantum fnc main() : int { return 1; }",
            ["quantum-task"] = "define pub fnc main() : int { return quantum task { 1 }; }"
        };
        foreach (var (name, source) in domainCases)
        {
            RejectDomain(() => { _ = OresParser.Parse(source); }, name + "/shipping");
            RejectDomain(() => { _ = OresStructuredParser.Parse(source); }, name + "/structured");
        }
        _ = OresStructuredParser.Parse("define pub fnc main() : int { let int quantum_bits = 2; return quantum_bits; }");
        Console.WriteLine($"{cases.Count} value boundary + {taskCases.Count} CPU/GPU task v2 + {borrowCases.Count} borrowed Task cases rejected by both frontends");
    }

    private static void RejectLegacyRegion(Action parse, string name, string keyword)
    {
        try { parse(); }
        catch (FormatException error)
        {
            if (!error.Message.Contains($"execution region '{keyword}' requires verified CPU/GPU Task lowering; no implicit CPU fallback", StringComparison.Ordinal))
                throw new Exception(name + ": wrong execution-domain diagnostic: " + error.Message);
            return;
        }
        throw new Exception(name + ": unsupported legacy region admitted");
    }

    private static void RejectTaskBorrow(Action parse, string name)
    {
        try { parse(); }
        catch (FormatException error)
        {
            if (!error.Message.Contains("execution task", StringComparison.OrdinalIgnoreCase))
                throw new Exception(name + ": rejection must occur at Task admission, got " + error.Message);
            return;
        }
        throw new Exception(name + ": borrowed Task was admitted without ownership proof");
    }

    private static void RejectDomain(Action parse, string name)
    {
        try { parse(); }
        catch (FormatException error)
        {
            if (!error.Message.Contains("execution region 'quantum'", StringComparison.Ordinal))
                throw new Exception(name + ": rejection must occur at execution-domain admission, got " + error.Message);
            return;
        }
        throw new Exception(name + ": quantum execution domain was admitted");
    }

    private static void Reject(Action parse, string name)
    {
        try { parse(); }
        catch (FormatException error)
        {
            if (string.IsNullOrWhiteSpace(error.Message))
                throw new Exception(name + ": missing diagnostic");
            return;
        }
        throw new Exception(name + ": unsupported source admitted");
    }
}

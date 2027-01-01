using System.Text.Json;
using Ores.Net.Compiler;

internal static class ToolHooksCapabilitiesV1Tests
{
    private static void Require(bool condition, string reason)
    {
        if (!condition) throw new Exception("Tool hooks capabilities v1 regression: " + reason);
    }

    public static void Run()
    {
        using var document = JsonDocument.Parse(ToolHooksCapabilitiesV1.Manifest());
        var root = document.RootElement;
        Require(root.GetProperty("schema").GetString() == "atto.tool-hooks.capabilities.v1", "schema");
        Require(root.GetProperty("contract").GetString() == "atto.tool-hooks.v1", "contract");
        var tools = root.GetProperty("tools");
        Require(tools.GetProperty("index").GetProperty("level").GetString() == "L1", "index level");
        Require(tools.GetProperty("coverage").GetProperty("level").GetString() == "L1" &&
            tools.GetProperty("coverage").GetProperty("modes")[0].GetString() == "aot", "coverage level");
        foreach (var tool in new[] { "profiler", "debugger", "tracer" })
            Require(tools.GetProperty(tool).GetProperty("level").GetString() == "L0" &&
                tools.GetProperty(tool).GetProperty("modes").GetArrayLength() == 0, tool + " emits no probes");
        var hooks = root.GetProperty("hooks");
        Require(hooks.EnumerateObject().Count() == 29, "complete hook catalogue");

        // Tie the claims to the producer: a branch-free program exports functions and
        // calls, but no statement sites or guards. Update both together.
        var kinds = IndexDeclarationsV1.Emit(
                "fnc add(a: int, b: int): int {\n  val c = a + b;\n  return c;\n}\nfnc main(): int {\n  val x = add(1, 2);\n  return x;\n}\n",
                "src/line.atto")
            .Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(line => { using var row = JsonDocument.Parse(line); return row.RootElement.GetProperty("kind").GetString(); })
            .ToHashSet();
        foreach (var (hook, kind) in new[] { ("fn.enter", "function"), ("call", "call") })
            Require(kinds.Contains(kind) && hooks.GetProperty(hook).GetProperty("index").GetString() == "partial", hook);
        foreach (var (hook, kind) in new[] { ("stmt", "site"), ("branch.arm", "guard") })
            Require(!kinds.Contains(kind) && !hooks.GetProperty(hook).TryGetProperty("index", out _) &&
                hooks.GetProperty(hook).GetProperty("coverage").GetString() == "supported", hook);
    }
}

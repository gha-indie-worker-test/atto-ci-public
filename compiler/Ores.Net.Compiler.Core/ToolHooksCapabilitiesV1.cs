using System.Text;

namespace Ores.Net.Compiler;

/// <summary>
/// atto.tool-hooks.v1 capability manifest (<c>oresnet --instrument-capabilities</c>).
/// Contract: atto-common-source docs/TOOL_HOOKS_V1.md, checked by tools/atto-hooks-conform.
/// Each status is what <see cref="IndexDeclarationsV1"/> emits today (invariant I8):
/// functions and direct calls have exact keys but are position-free, and bodies outside
/// the scalar profile are declared gaps, so fn.enter and call are partial for index.
/// The index has no statement sites, guards, actor or error records. Coverage
/// (<see cref="CoverageCilV1"/>) counts function entries, statements and branch outcomes in
/// AOT output. There are no profiler, debugger or tracer probes.
/// </summary>
public static class ToolHooksCapabilitiesV1
{
    private static readonly string[] Coverage = ["stmt", "branch.arm", "branch.else_implicit"];

    private static readonly string[] Unsupported =
    [
        "fn.exit.normal", "fn.exit.throw", "fn.exit.raise", "fn.exit.panic", "fn.exit.cancel",
        "alloc", "free",
        "actor.spawn", "actor.send", "actor.receive", "actor.exit", "actor.restart",
        "task.suspend", "task.resume",
        "error.throw", "error.raise", "error.catch", "error.recover",
        "cleanup.defer", "cleanup.finally",
        "boundary.http", "boundary.tcp", "boundary.file", "boundary.db",
    ];

    public static string Manifest()
    {
        var output = new StringBuilder();
        output.Append("""
            {
              "schema": "atto.tool-hooks.capabilities.v1",
              "backend": "atto-source.net",
              "compiler_version": "net-checked-scalar-body-v1",
              "contract": "atto.tool-hooks.v1",
              "scope": "oresnet; index facts cover the closed scalar declaration profile only, are position-free, and export no statement sites or guards; coverage adds AOT counters to the CIL of one closed source of functions (no match, trap, throw, tasks, modules, classes, actors or if expressions) and refuses anything else with E_COVERAGE_UNSUPPORTED; no profiler, debugger or tracer probes are emitted",
              "flags": {"index": "--index-facts-v1 SOURCE.atto UNIT", "coverage": "compile-coverage-v1 SOURCE.atto UNIT --map MAP.json --out path/OresGenerated.dll"},
              "tools": {
                "index": {"modes": ["aot"], "level": "L1"},
                "coverage": {"modes": ["aot"], "level": "L1"},
                "profiler": {"modes": [], "level": "L0"},
                "debugger": {"modes": [], "level": "L0"},
                "tracer": {"modes": [], "level": "L0"}
              },
              "hooks": {

            """.ReplaceLineEndings("\n"));
        var rows = new[]
            {
                "    \"fn.enter\": {\"index\": \"partial\", \"coverage\": \"supported\", \"*\": \"unsupported\"}",
                "    \"call\": {\"index\": \"partial\", \"*\": \"unsupported\"}",
            }
            .Concat(Coverage.Select(h => $"    \"{h}\": {{\"coverage\": \"supported\", \"*\": \"unsupported\"}}"))
            .Concat(Unsupported.Select(h => $"    \"{h}\": \"unsupported\""));
        output.Append(string.Join(",\n", rows)).Append("\n  }\n}\n");
        return output.ToString();
    }
}

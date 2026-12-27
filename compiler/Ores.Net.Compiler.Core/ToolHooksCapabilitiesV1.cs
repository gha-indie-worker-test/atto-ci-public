using System.Text;

namespace Ores.Net.Compiler;

/// <summary>
/// atto.tool-hooks.v1 capability manifest (<c>oresnet --instrument-capabilities</c>).
/// Contract: atto-common-source docs/TOOL_HOOKS_V1.md, checked by tools/atto-hooks-conform.
/// Each status is what <see cref="IndexDeclarationsV1"/> emits today (invariant I8):
/// functions and direct calls have exact keys but are position-free, and bodies outside
/// the scalar profile are declared gaps, so fn.enter and call are partial for index.
/// No statement sites, guards, actor or error records, and no coverage, profiler,
/// debugger or tracer probes are emitted.
/// </summary>
public static class ToolHooksCapabilitiesV1
{
    private static readonly string[] IndexPartial = ["fn.enter", "call"];

    private static readonly string[] Unsupported =
    [
        "fn.exit.normal", "fn.exit.throw", "fn.exit.raise", "fn.exit.panic", "fn.exit.cancel",
        "stmt", "branch.arm", "branch.else_implicit", "alloc", "free",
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
              "scope": "oresnet; index facts cover the closed scalar declaration profile only, are position-free, and export no statement sites or guards; no coverage, profiler, debugger or tracer probes are emitted",
              "flags": {"index": "--index-facts-v1 SOURCE.atto UNIT"},
              "tools": {
                "index": {"modes": ["aot"], "level": "L1"},
                "coverage": {"modes": [], "level": "L0"},
                "profiler": {"modes": [], "level": "L0"},
                "debugger": {"modes": [], "level": "L0"},
                "tracer": {"modes": [], "level": "L0"}
              },
              "hooks": {

            """.ReplaceLineEndings("\n"));
        var rows = IndexPartial.Select(h => $"    \"{h}\": {{\"index\": \"partial\", \"*\": \"unsupported\"}}")
            .Concat(Unsupported.Select(h => $"    \"{h}\": \"unsupported\""));
        output.Append(string.Join(",\n", rows)).Append("\n  }\n}\n");
        return output.ToString();
    }
}

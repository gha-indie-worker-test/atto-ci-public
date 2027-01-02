using System.Globalization;
using System.Runtime.CompilerServices;

namespace Ores.Net.Compiler;

public sealed record CoverageSiteV1(string Key, string Kind, string Symbol, int Line, int Column);

public static partial class OresStructuredParser
{
    internal static List<(string Text, int Offset)> CoverageTokens(string source)
    {
        var lexer = new Lexer(source);
        var tokens = new List<(string, int)>();
        while (lexer.Read() is { Text.Length: > 0 } token) tokens.Add((token.Text, token.Offset));
        return tokens;
    }
}

/// <summary>
/// atto.tool-hooks.v1 coverage sites of one closed source of functions. Keys are those of
/// atto-source.rs, atto-source.llvm and atto-source.cranelift:
///   function entry  &lt;name&gt;/&lt;arity&gt;
///   statement       &lt;fn&gt;/site/&lt;n&gt;
///   if / else arm   &lt;fn&gt;/g&lt;n&gt;
///   missing else    &lt;fn&gt;/coverage/&lt;event&gt;
/// Events are counted in check order: entry, each statement before its parts, an arm after its
/// body, a missing else after every arm.
/// The parser rewrites some statements, so the plan is checked against the source tokens. A
/// control keyword it cannot account for fails with E_COVERAGE_UNSUPPORTED.
/// </summary>
internal sealed class CoveragePlanV1
{
    private sealed class Slots
    {
        public int Site = -1, Then = -1, Else = -1;
    }

    // '^' is a return here; '^^' (xor) is a token of its own.
    private static readonly HashSet<string> Control = new(StringComparer.Ordinal)
    {
        "return", "^", "return?", "^?", "return?=", "^?=", "if", "ifnot", "unless", "elif", "elseif", "else",
        "guard", "while", "for", "loop", "break", "continue", "defer", "try", "catch", "finally", "throw",
        "throw!", "raise", "raise!", "panic", "panic!", "trap", "trap!", "match", "switch", "val", "let",
        "const", "readonly", "await", "async", "spawn", "yield", "recover", "sync", "::", "class", "actor", "struct",
        "enum", "import", "module", "namespace", "use", "export",
    };

    private readonly string source;
    private readonly List<(string Text, int Offset)> tokens;
    private readonly Dictionary<int, int> tokenAt = new();
    private readonly HashSet<int> claimed = new();
    private readonly List<int> lines = new() { 0 };
    private readonly List<(CoverageSiteV1 Site, Action<int> Assign)> found = new();
    private readonly Dictionary<StructuredStmt, Slots> slots = new(ReferenceEqualityComparer.Instance);
    private readonly Dictionary<string, int> entries = new(StringComparer.Ordinal);
    private readonly HashSet<StructuredStmt> fallthrough = new(ReferenceEqualityComparer.Instance);
    // A for update that no path reaches is not lowered. Its site stays in the map and reads zero.
    private readonly HashSet<int> mayBeUnreached = new();
    private readonly List<Slots> loopUpdates = new();
    private readonly HashSet<int> emitted = new();
    private string function = "";
    private int statements, guards, events, last;

    public IReadOnlyList<CoverageSiteV1> Sites { get; }

    public CoveragePlanV1(StructuredProgram program, string source)
    {
        this.source = source;
        tokens = OresStructuredParser.CoverageTokens(source);
        for (int i = 0; i < tokens.Count; i++) tokenAt.Add(tokens[i].Offset, i);
        for (int i = 0; i < source.Length; i++)
            if (source[i] == '\n') lines.Add(i + 1);

        if (program.Protocols.Count != 0 || program.ProtocolActors.Count != 0)
            throw Unsupported("protocols and actors");
        foreach (var helper in program.Functions?.Values ?? Enumerable.Empty<StructuredFunction>())
            Function(helper.Name, helper.Parameters.Count, helper.Body);
        Function(program.Name, 0, program.Body);
        foreach (var (text, offset) in tokens)
            if (Control.Contains(text) && !claimed.Contains(offset))
                throw Unsupported($"'{text}' at line {Position(offset).Line} has no coverage lowering");
        Sites = Number();
    }

    internal static FormatException Unsupported(string what) => new("E_COVERAGE_UNSUPPORTED: " + what);
    internal static FormatException Inventory(string what) =>
        new("E_COVERAGE_INVENTORY: " + what + " (compiler bug)");

    // ---- used by the lowering; each site is emitted exactly once ----

    public int Entry(string name) => Emit(entries.TryGetValue(name, out int site)
        ? site : throw Inventory($"function '{name}' was not planned"));
    public int? Statement(StructuredStmt statement) =>
        fallthrough.Contains(statement) ? null : Emit(Planned(statement).Site);
    public int Then(StructuredIf statement) => Emit(Planned(statement).Then);
    public int Else(StructuredIf statement) => Emit(Planned(statement).Else);

    public void RequireAll()
    {
        for (int i = 0; i < Sites.Count; i++)
            if (!emitted.Contains(i) && !mayBeUnreached.Contains(i))
                throw Inventory($"site '{Sites[i].Key}' has no counter");
    }

    private Slots Planned(StructuredStmt statement) => slots.TryGetValue(statement, out var planned)
        ? planned : throw Inventory("a statement was not planned");

    private int Emit(int site) => site >= 0 && emitted.Add(site)
        ? site : throw Inventory("a site was counted twice or never planned");

    // ---- planning ----

    private (int Line, int Column) Position(int offset)
    {
        int line = lines.BinarySearch(offset);
        if (line < 0) line = ~line - 1;
        int column = 1; // in characters, not UTF-16 units
        for (int i = lines[line]; i < offset; i++)
            if (!char.IsLowSurrogate(source[i])) column++;
        return (line + 1, column);
    }

    private int Token(int offset) => tokenAt.TryGetValue(offset, out int at)
        ? at : throw Unsupported("a statement has no source token of its own");

    private string Text(int index) => index >= 0 && index < tokens.Count ? tokens[index].Text : "";

    private void Hit(string key, string kind, int offset, Action<int> assign)
    {
        var (line, column) = Position(offset);
        found.Add((new CoverageSiteV1(key, kind, function, line, column), assign));
        events++;
    }

    private static string Text(string prefix, int number) =>
        prefix + number.ToString(CultureInfo.InvariantCulture);

    // Statements are planned in source order. Anything else means the parser moved or made code.
    private Slots Site(StructuredStmt statement, int offset)
    {
        _ = Token(offset);
        if (offset <= last || !claimed.Add(offset)) throw Unsupported("a rewritten statement");
        last = offset;
        var planned = new Slots();
        slots.Add(statement, planned);
        Hit(Text(function + "/site/", statements++), "region", offset, site => planned.Site = site);
        return planned;
    }

    private void Arm(IReadOnlyList<StructuredStmt> body, int offset, Action<int> assign)
    {
        int guard = guards++;
        foreach (var statement in body) Plan(statement);
        Hit(Text(function + "/g", guard), "branch", offset, assign);
    }

    // Where an arm points, as in atto-source.rs: the condition's outermost operator, its
    // parenthesis when that encloses all of it, or the keyword that negates it.
    private int ConditionStart(int keyword, StructuredExpr condition)
    {
        if (Text(keyword) != "if") return tokens[keyword].Offset;
        // A method call is at its dot.
        int at = Token(condition.Offset), start = Text(at - 1) == "." ? tokens[at - 1].Offset : condition.Offset;
        at = keyword + 1;
        if (Text(at) != "(") return start;
        int depth = 0;
        for (; at < tokens.Count; at++)
        {
            if (Text(at) == "(") depth++;
            else if (Text(at) == ")" && --depth == 0) break;
        }
        return Text(at + 1) is "{" or "then" or "do" or ";" ? tokens[keyword + 1].Offset : start;
    }

    // Claims the else that opens an arm: the nearest unclaimed one before its first statement.
    private void ClaimElse(IReadOnlyList<StructuredStmt> body)
    {
        if (body.Count == 0) throw Unsupported("an empty else arm");
        int first = Token(body[0].Offset), at = first - 1;
        while (at > 0 && tokens[at].Offset > last && Text(at) != "else") at--;
        if (Text(at) != "else" || !claimed.Add(tokens[at].Offset))
            throw Unsupported("an else arm without its keyword");
        if (at == first - 1 && Text(first) == "if")
            throw Unsupported("'else if'; use else { if ... }");
    }

    private void Plan(StructuredStmt statement)
    {
        switch (statement)
        {
            case StructuredLet local:
                if (local.Name.StartsWith('$') && !local.Name.StartsWith("$let_shadow_", StringComparison.Ordinal))
                    throw Unsupported("a compiler-made local");
                Site(statement, statement.Offset);
                return;
            case StructuredSet:
            case StructuredReturn:
            case StructuredReturnVoid:
            case StructuredBreak:
            case StructuredContinue:
                Site(statement, statement.Offset);
                return;
            case StructuredIf branch:
            {
                int head = Token(branch.Offset);
                if (Text(head) == "do") head++;
                if (Text(head) is not ("if" or "ifnot" or "unless" or "guard"))
                    throw Unsupported($"a branch written as '{Text(head)}'");
                int start = tokens[head].Offset;
                var planned = Site(branch, start);
                if (Text(head) == "guard" && branch.Then.Count != 0)
                {
                    // guard c else ... end
                    int before = Token(branch.Then[0].Offset) - 1;
                    if (Text(before) == "else") claimed.Add(tokens[before].Offset);
                }
                Arm(branch.Then, ConditionStart(head, branch.Condition), site => planned.Then = site);
                if (branch.Else is null)
                    Hit(Text(function + "/coverage/", events), "branch", start, site => planned.Else = site);
                else
                {
                    ClaimElse(branch.Else);
                    Arm(branch.Else, start, site => planned.Else = site);
                }
                return;
            }
            case StructuredWhile loop:
            {
                Site(loop, loop.Offset);
                string head = Text(Token(loop.Offset));
                if (head is not ("while" or "for" or "loop") || (head == "for") != (loop.Update is not null))
                    throw Unsupported("a rewritten loop");
                if (loop.Initializer is { } initializer) Plan(initializer);
                if (head != "loop") guards++; // a loop condition uses a guard number but has no arms
                foreach (var inner in loop.Body) Plan(inner);
                if (loop.Update is { } update)
                {
                    // The update clause is numbered after the body it precedes.
                    int resume = last;
                    last = loop.Offset;
                    var planned = Site(update, update.Offset);
                    loopUpdates.Add(planned);
                    last = resume;
                }
                return;
            }
            default:
                throw Unsupported("match, tasks, errors, aggregates and other statements");
        }
    }

    private void Function(string name, int arity, IReadOnlyList<StructuredStmt> body)
    {
        int depth = 0, at = -1;
        for (int i = 0; i < tokens.Count; i++)
        {
            if (Text(i) is "{" or "(") depth++;
            else if (Text(i) is "}" or ")") depth--;
            if (depth != 0 || Text(i) != name || Text(i + 1) != "(") continue;
            if (at >= 0) throw Unsupported("a function whose name is not unique in the source");
            at = i;
        }
        if (at < 0) throw Unsupported("a generated, generic or renamed function");
        function = name + "/" + arity.ToString(CultureInfo.InvariantCulture);
        statements = guards = events = 0;
        last = tokens[at].Offset;
        Hit(function, "function", tokens[at].Offset, site => entries.Add(name, site));
        foreach (var statement in body)
        {
            // The parser ends a void function that falls through with a return placed at the declaration.
            if (statement is StructuredReturnVoid && ReferenceEquals(statement, body[^1]) &&
                statement.Offset < tokens[at].Offset)
                fallthrough.Add(statement);
            else Plan(statement);
        }
    }

    private List<CoverageSiteV1> Number()
    {
        found.Sort((a, b) => string.CompareOrdinal(a.Site.Key, b.Site.Key));
        var sites = new List<CoverageSiteV1>(found.Count);
        foreach (var (site, assign) in found)
        {
            if (sites.Count != 0 && sites[^1].Key == site.Key) throw Inventory("duplicate site " + site.Key);
            assign(sites.Count);
            sites.Add(site);
        }
        foreach (var planned in loopUpdates) mayBeUnreached.Add(planned.Site);
        return sites;
    }
}

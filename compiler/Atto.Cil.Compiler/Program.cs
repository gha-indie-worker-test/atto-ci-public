using System.Globalization;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Text;

namespace Atto.Cil.Compiler;

internal sealed class CompilerError(string code, string message, string? unresolvedValue = null) : Exception(message)
{
    internal static CompilerError AssignNeedsArrow(string name) =>
        new("E_ASSIGN_NEEDS_ARROW", $"write `set {name} <- value` to give a variable a new value");

    internal string Code { get; } = code;
    // Resolver-owned detail, never reconstructed from legacy error text.
    internal string? UnresolvedValue { get; } = unresolvedValue;
}
// Bounded custom-delimiter reader for direct stdio values only.
internal static class PipeTemplateTextV1
{
    internal static bool HasOpener(string source, int at) =>
        source.AsSpan(at).StartsWith("@|", StringComparison.Ordinal) ||
        source.AsSpan(at).StartsWith("@@", StringComparison.Ordinal);

    internal static (int End, string Text, List<string> Segments, List<Expression> Holes) Read(string source, int start)
    {
        int i = start + 2;
        string tag = "";
        if (!HasOpener(source, start)) throw new CompilerError("E_PIPE_TEMPLATE_OPENER", "expected template opener");
        if (source[start + 1] == '@')
        {
            int from = i;
            while (i < source.Length && source[i] != '|')
            {
                if (source[i] < '!' || source[i] > '~' || source[i] == '\\')
                    throw new CompilerError("E_PIPE_TEMPLATE_TAG_CHAR", "invalid template tag");
                if (i - from == 64) throw new CompilerError("E_PIPE_TEMPLATE_FENCE_LIMIT", "tag exceeds 64 bytes");
                i++;
            }
            if (i == source.Length || i == from) throw new CompilerError("E_PIPE_TEMPLATE_OPENER", "missing template tag or delimiter");
            tag = source[from..i++];
        }
        string close = tag + "|", escapedClose = tag + "\\|";
        var value = new StringBuilder();
        List<string> segments = [];
        List<Expression> holes = [];
        while (i < source.Length)
        {
            if (source.AsSpan(i).StartsWith(close, StringComparison.Ordinal))
            {
                var text = value.ToString();
                segments.Add(text);
                int bytes = segments.Sum(v => Encoding.UTF8.GetByteCount(v));
                if (bytes > 4096)
                    throw new CompilerError("E_LIMIT", "template text exceeds 4096 UTF-8 bytes");
                if (holes.Count != 0 && bytes + 20 * holes.Count > 256)
                    throw new CompilerError("E_PIPE_TEMPLATE_BUDGET", "dynamic template exceeds 256 UTF-8 bytes");
                return (i + close.Length, text, segments, holes);
            }
            if (tag.Length != 0 && source.AsSpan(i).StartsWith(escapedClose, StringComparison.Ordinal))
            { value.Append(close); i += escapedClose.Length; continue; }
            char c = source[i];
            if (c == '\\' && i + 1 < source.Length && source[i + 1] is '\\' or '|' or '$')
            { value.Append(source[i + 1]); i += 2; continue; }
            if (source.AsSpan(i).StartsWith("$" + "{", StringComparison.Ordinal))
            {
                if (holes.Count == 8)
                    throw new CompilerError("E_PIPE_TEMPLATE_BUDGET", "eight dynamic holes maximum");
                i += 2;
                while (i < source.Length && source[i] is ' ' or '\t') i++;
                int from = i;
                if (i == source.Length || !(char.IsAsciiLetter(source[i]) || source[i] == '_'))
                    throw new CompilerError("E_PIPE_TEMPLATE_INTERPOLATION_UNSUPPORTED", "bound i64 identifier required");
                i++;
                while (i < source.Length && (char.IsAsciiLetterOrDigit(source[i]) || source[i] == '_'))
                {
                    if (i - from == 64)
                        throw new CompilerError("E_PIPE_TEMPLATE_INTERPOLATION_UNSUPPORTED", "identifier too long");
                    i++;
                }
                string name = source[from..i];
                while (i < source.Length && source[i] is ' ' or '\t') i++;
                Expression hole = new Arg(name);
                if (i < source.Length && source[i] is '+' or '-')
                {
                    string op = source[i++].ToString();
                    while (i < source.Length && source[i] is ' ' or '\t') i++;
                    int digits = i;
                    while (i < source.Length && char.IsAsciiDigit(source[i]))
                    {
                        if (i - digits == 19)
                            throw new CompilerError("E_PIPE_TEMPLATE_INTERPOLATION_UNSUPPORTED", "i64 literal limit");
                        i++;
                    }
                    string raw = source[digits..i];
                    if (raw.Length == 0 || (raw.Length > 1 && raw[0] == '0') ||
                        !long.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out long n))
                        throw new CompilerError("E_PIPE_TEMPLATE_INTERPOLATION_UNSUPPORTED", "canonical nonnegative i64 literal required");
                    hole = new Binary(op, hole, new Literal(n));
                    while (i < source.Length && source[i] is ' ' or '\t') i++;
                }
                if (i == source.Length || source[i++] != '}')
                    throw new CompilerError("E_PIPE_TEMPLATE_INTERPOLATION_UNSUPPORTED", "bound i64 identifier or checked +/- literal required");
                segments.Add(value.ToString());
                value.Clear();
                holes.Add(hole);
                continue;
            }
            if (char.IsHighSurrogate(c) && i + 1 < source.Length && char.IsLowSurrogate(source[i + 1]))
            {
                var category = CharUnicodeInfo.GetUnicodeCategory(source, i);
                if (category is UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator)
                    throw new CompilerError("E_SOURCE", "unsafe template source scalar");
                value.Append(c).Append(source[i + 1]); i += 2; continue;
            }
            if ((char.IsControl(c) && c is not ('\t' or '\r' or '\n')) ||
                char.GetUnicodeCategory(c) is UnicodeCategory.Format or UnicodeCategory.Surrogate or UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator)
                throw new CompilerError("E_SOURCE", "unsafe template source scalar");
            value.Append(c); i++;
        }
        throw new CompilerError("E_PIPE_TEMPLATE_UNTERMINATED", "missing exact template closing delimiter");
    }
}

internal abstract record Expression;
internal sealed record Literal(long Number) : Expression;
internal sealed record BoolLiteral(bool Value) : Expression;
internal sealed record ValueIf(Expression Condition, Expression Yes, Expression No) : Expression;
internal sealed record ArmLet(string Name, Expression Init, Expression Body) : Expression;
internal sealed record BooleanNot(Expression Value) : Expression;
internal sealed record Sequence(List<Expression> Items) : Expression;
internal sealed record InlineTask(List<InlineTask> Prelude, Expression? Result) : Expression;
internal sealed record Arg(string Name) : Expression;
internal sealed record Binary(string Op, Expression Left, Expression Right) : Expression
{
    // Integer.div_trunc is its own operator: a float-returning helper turns an
    // outer "/" into binary64 division, and the named form must never do that.
    internal const string DivTrunc = "div_trunc";
}
internal sealed record Call(string Name, List<Expression> Args, bool Intrinsic = false, bool RecordApply = false) : Expression;
// Only a direct call operand can carry this label; it is never a value expression.
internal sealed record NamedActual(string Name, Expression Value) : Expression;
internal sealed record RecurState(string Name, Expression Init);
internal sealed record RecurExit(Expression Predicate, Expression Result);
internal sealed record RecurLoop(List<RecurState> States, List<RecurExit> Exits, List<Expression> Updates) : Expression;
// A bounded, integer-only return-position match. Binders are scoped to each arm.
// The match subject is evaluated exactly once into a CIL local.
internal sealed record ValueArm(long? Literal, string? Binding, Expression? Guard, Expression Result);
internal sealed record ValueMatch(Expression Subject, List<ValueArm> Arms) : Expression;
// The admitted statement profile is deliberately bounded: output statements
// execute in source order, then one final return. No silent fallthrough.
internal abstract record Statement;
internal sealed record LocalBinding(string Name, Expression Initializer) : Statement;
internal sealed record PrintLine(Expression Value) : Statement;
internal enum StdioTarget { Stdout, Stderr, Metadata }
internal sealed record PrintRecord(string Text, StdioTarget Target = StdioTarget.Stdout) : Statement;
internal sealed record PrintTemplateRecord(List<string> Segments, List<Expression> Holes, bool Newline) : Statement;
internal sealed record MutablePointerCall(string Helper, string Storage, Expression? Scalar = null) : Statement;
internal sealed record InlineTaskStmt(InlineTask Task) : Statement;
internal sealed record ReturnStmt(Expression Value) : Statement;
internal sealed record ConditionalReturnStmt(Expression Condition, Expression Value) : Statement;
// Only the typed scalar profile constructs these two. A call's value, if any, is dropped.
internal sealed record CallStmt(Call Call) : Statement;
internal sealed record VoidReturnStmt : Statement;
// Only the explicitly typed scalar profile constructs these return-only blocks.
internal sealed record TypedIfStmt(Expression Condition, List<Statement> Yes, List<Statement>? No) : Statement
{
    internal bool Terminal => No != null && Returns(Yes) && Returns(No);
    internal static bool Returns(List<Statement> body) =>
        body.Count != 0 && (body[^1] is ReturnStmt or VoidReturnStmt || body[^1] is TypedIfStmt { Terminal: true });
}
// Signed i64 guest results; bool is internal to guards.
internal enum CheckedType { Int, Bool, Void, Float }
internal sealed record Function(string Name, List<string> Args,
    CheckedType ReturnType, List<Statement> Body, long? MutableWrite = null, bool MutableScalar = false, bool CompilerGenerated = false, PointPlacement? Placement = null, IReadOnlyList<CheckedType>? ParameterTypes = null)
{
    internal int StructLocals { get; init; }
    internal CheckedType ParameterType(int index) => ParameterTypes?[index] ?? CheckedType.Int;
}

// Typed, local-only read lease. Source pointer authority is verified and
// erased before ordinary CIL lowering; it is never represented as a raw
// address, heap object, or owner-releasing CheckedRef<Class>.
internal sealed record BorrowedLocalIntPlan(
    string Referent, string Handle, string ReadCopy, long Initial)
{
    internal Function ToVerifiedScalarFunction()
    {
        if (Referent == Handle || Referent == ReadCopy || Handle == ReadCopy)
            throw new CompilerError("E_POINTER_ALIAS", "local pointer places and handles must be distinct");
        if (new[] { Referent, Handle, ReadCopy }.Any(n =>
                n is "main" or "rt" or "ref" or "deref" or "unref" or
                    "Pointer" or "int" or "val" or "let" or "return" or "fnc"))
            throw new CompilerError("E_POINTER_NAME", "pointer operand shadows a language keyword");
        // The closed-world source parser proved one readonly copy, an
        // exactly-once release, and all-path scalar return. With no
        // observable pointer identity, this is a legal stack-promotion
        // to ordinary i64 CIL, not a guest pointer allocation.
        return new Function("main", [], CheckedType.Int, [new ReturnStmt(new Literal(Initial))]);
    }
}

// Hidden identity cannot be represented by a source token. The same closed
// expression validator runs at parse and CIL admission, before any emission.
internal static class NamedStage
{
    internal const string Identity = "$closed_named_stage";
    internal const int MaxEdges = 1024;
    internal static Expression Close(Expression e, string parameter, string self,
        ref int budget, int depth = 0, bool root = true)
    {
        if (++budget > 128 || depth > 16)
            throw new CompilerError("E_NAMED_STAGE_BUDGET", "closed expression budget");
        switch (e)
        {
            case Literal: return e;
            case Arg a when a.Name == parameter: return e;
            case Binary b when b.Op is "+" or "-" or "*":
                return new Binary(b.Op, Close(b.Left, parameter, self, ref budget, depth+1, false),
                    Close(b.Right, parameter, self, ref budget, depth+1, false));
            case Call call when call.Name == self && call.Args.Count == 1 && !call.Intrinsic && !call.RecordApply:
                return new Call(Identity, [Close(call.Args[0], parameter, self, ref budget, depth+1, false)]);
            case ValueMatch m when root:
            {
                if (m.Arms.Count is < 1 or > 16)
                    throw new CompilerError("E_NAMED_STAGE_MATCH", "match arm budget");
                var subject = Close(m.Subject, parameter, self, ref budget, depth+1, false);
                HashSet<long> keys = [];
                List<ValueArm> arms = [];
                for (int i=0; i<m.Arms.Count; i++)
                {
                    var arm=m.Arms[i];
                    if (arm.Binding != null || arm.Guard != null ||
                        (arm.Literal is long key ? !keys.Add(key) : i != m.Arms.Count-1))
                        throw new CompilerError("E_NAMED_STAGE_MATCH", "invalid closed match arm");
                    arms.Add(new ValueArm(arm.Literal,null,null,
                        Close(arm.Result, parameter,self,ref budget,depth+1,false)));
                }
                if (arms[^1].Literal != null)
                    throw new CompilerError("E_NAMED_STAGE_MATCH", "wildcard required");
                return new ValueMatch(subject,arms);
            }
            default: throw new CompilerError("E_NAMED_STAGE_CLOSED_INT", "unsupported closed integer expression");
        }
    }
    internal static bool Verify(List<Function> functions)
    {
        if (!functions.Any(f => f.Name == Identity)) return false;
        if (functions.Count != 2 || functions[0].Name != "main" ||
            functions[1].Name != Identity || !functions[1].CompilerGenerated || functions[0].CompilerGenerated || functions.Any(f => f.MutableWrite != null ||
                f.MutableScalar || f.ReturnType != CheckedType.Int || f.Body.Count != 1) ||
            functions[0].Args.Count != 0 || functions[1].Args.Count != 1 ||
            functions[1].Args[0].StartsWith('$') ||
            functions[0].Body[0] is not ReturnStmt { Value: Call entry } ||
            entry.Name != Identity || entry.Intrinsic || entry.RecordApply || entry.Args.Count != 1 || entry.Args[0] is not Literal ||
            functions[1].Body[0] is not ReturnStmt body)
            throw new CompilerError("E_NAMED_STAGE_GRAPH", "invalid private recursive graph");
        int budget=0;
        _ = Close(body.Value,functions[1].Args[0],Identity,ref budget);
        return true;
    }
}


internal enum PointOp { Construct, Bind, CopyField, Detach, Destroy, Free }
internal sealed record PointStep(PointOp Op, long X = 0, long Y = 0, int Field = 0);
internal sealed record PointPlacement(List<PointStep> Steps, List<int> Result)
{
    internal static CompilerError Invalid() => new("E_POINTER_PLACEMENT", "invalid closed typed Point placement profile");
    internal void Verify()
    {
        if (Steps.Count is < 1 or > 32 || Result.Count is < 1 or > 2) throw Invalid();
        int state = 0, generation = 0;
        int? bound = null;
        long[] fields = [0, 0];
        List<long> copies = [];
        foreach (var s in Steps)
        {
            if (s.Op != PointOp.Construct && (s.X != 0 || s.Y != 0) ||
                s.Op != PointOp.CopyField && s.Field != 0) throw Invalid();
            switch (s.Op)
            {
                case PointOp.Construct when state == 0 && bound == null && s.X >= 0 && s.Y >= 0:
                    fields = [s.X,s.Y]; generation++; state = 1; break;
                case PointOp.Bind when state == 1 && bound == null: bound = generation; break;
                case PointOp.CopyField when state == 1 && bound == generation && s.Field is 0 or 1:
                    copies.Add(fields[s.Field]); break;
                case PointOp.Detach when state == 1 && bound == generation: bound = null; break;
                case PointOp.Destroy when state == 1 && bound == null: state = 0; break;
                case PointOp.Free when state == 0 && bound == null: state = 2; break;
                default: throw Invalid();
            }
        }
        if (state != 2 || bound != null) throw Invalid();
        long answer = 0;
        try {
            foreach (int i in Result)
            {
                if (i < 0 || i >= copies.Count) throw Invalid();
                answer = checked(answer + copies[i]);
            }
        } catch (OverflowException) { throw Invalid(); }
    }
}

internal sealed partial class Parser
{
    private readonly List<string> _tokens = [];
    private readonly List<int> _offsets = [];
    private readonly int _localLimit;
    private readonly string _source;
    private int _position;
    private bool _originalTokenStream = true;
    private bool _matcherProfile;
    private readonly Dictionary<string, long[][]> _matcherArrays = new(StringComparer.Ordinal);
    private readonly Dictionary<string, long[]> _matcherConstants = new(StringComparer.Ordinal);
    internal List<int> RedundantReturnOffsets { get; } = [];
    private string Peek => _tokens[_position];
    private bool Eat(string s) { if (Peek != s) return false; _position++; return true; }
    private void Require(string s)
    {
        if (!Eat(s)) throw new CompilerError("E_PARSE", $"expected {s}; got {Peek}");
    }
    private string Name()
    {
        var name = Peek;
        if (name.Length == 0 || !(name[0] is >= 'a' and <= 'z' or '_') ||
            name.Any(c => !(c is >= 'a' and <= 'z' or >= '0' and <= '9' or '_')) ||
            Ores.Net.Compiler.PrimitiveSpelling.IsSized(name) ||
            name is "fnc" or "pub" or "return" or "int" or "float" or "bool" or "val" or "let"
                or "const" or "set" or "true" or "false" or "actor" or "unsafe" or "await" or "async"
                or "susp" or "suspends" or "critical" or "trap" or "panic"
                or "raise" or "throw" or "borrow" or "take" or "share"
                or "copy" or "drop" or "pin" or "rt" or "io" or "stdio"
                or "process" or "spawn" or "select" or "import" or "module"
                or "define" or "namespace" or "use" or "pipe" or "rpipe"
                or "sync" or "task" or "do" or "yield" or "ref" or "deref" or "unref")
            throw new CompilerError("E_NAME", $"expected snake_case identifier, got {name}");
        if (_matcherConstants.ContainsKey(name) || _matcherArrays.ContainsKey(name))
            throw new CompilerError("E_PATTERN_NAME", "compile-time Pattern name cannot escape or be shadowed");
        _position++;
        return name;
    }
    internal IReadOnlyList<string> CountedTokens => _tokens;
    internal bool OriginalPortableShape(out string subject, out int offset)
    {
        subject = ""; offset = 0;
        if (!_originalTokenStream || _tokens.Count != 13) return false;
        string[] expected = ["pub", "fnc", "main", "(", ")", ":", "int", "{", "return", "", ";", "}", "<eof>"];
        for (int i = 0; i < expected.Length; i++)
            if (i != 9 && _tokens[i] != expected[i]) return false;
        subject = _tokens[9]; offset = _offsets[9];
        return (PortableDiagnosticCheck.Identifier(subject) ||
            (subject.Length > 0 && subject.All(ch => ch is >= '0' and <= '9'))) &&
            offset >= 0 && offset + subject.Length <= _source.Length &&
            _source.AsSpan(offset, subject.Length).SequenceEqual(subject.AsSpan());
    }
    internal Parser(string source, bool countedReady = false, bool typedScalar = false, int localLimit = 4, bool boundedFp64 = false)
    {
        _source = source;
        _localLimit = localLimit;
        if (Encoding.UTF8.GetByteCount(source) > 65536)
            throw new CompilerError("E_LIMIT", "64 KiB source limit");
        // Keep the existing raw control/format policy. A supplementary scalar
        // is accepted only in a quoted string in the existing string-capable
        // profile, never as a program token or as an unpaired UTF-16 unit.
        bool inString = false, inComment = false, escaped = false;
        for (int j = 0; j < source.Length; j++)
        {
            char c = source[j];
            if (!inString && !inComment && PipeTemplateTextV1.HasOpener(source, j))
            {
                if (typedScalar || countedReady)
                    throw new CompilerError("E_PIPE_TEMPLATE_BACKEND_UNSUPPORTED", "template unavailable in selected profile");
                j = PipeTemplateTextV1.Read(source, j).End - 1;
                continue;
            }
            if (char.IsHighSurrogate(c) && j + 1 < source.Length &&
                char.IsLowSurrogate(source[j + 1]) && inString && !escaped)
            {
                var category = CharUnicodeInfo.GetUnicodeCategory(source, j);
                if (category is UnicodeCategory.Control or UnicodeCategory.Format or
                    UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator)
                    throw new CompilerError("E_SOURCE", "unsafe source control or format character");
                j++;
                continue;
            }
            if ((char.IsControl(c) && c is not ('\t' or '\n' or '\r')) ||
                char.GetUnicodeCategory(c) is UnicodeCategory.Format or UnicodeCategory.Surrogate or UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator)
                throw new CompilerError("E_SOURCE", "unsafe source control or format character");
            if (inComment)
            {
                if (c == '\n') inComment = false;
            }
            else if (inString)
            {
                if (escaped) escaped = false;
                else if (c == '\\') escaped = true;
                else if (c == '"') inString = false;
            }
            else if (c == '/' && j + 1 < source.Length && source[j + 1] == '/')
                inComment = true;
            else if (c == '"' && !countedReady)
                inString = true;
        }
        for (int i = 0; i < source.Length;)
        {
            var c = source[i];
            if (c is ' ' or '\t' or '\r' or '\n') { i++; continue; }
            if (c == '/' && i + 1 < source.Length && source[i + 1] == '/')
            {
                while (i < source.Length && source[i] != '\n') i++;
                continue;
            }
            if (c > 127 && !(c == '•' && !typedScalar && !countedReady))
                throw new CompilerError("E_SOURCE", "non-ASCII program token");
            int start = i++;
            if (!typedScalar && !countedReady && PipeTemplateTextV1.HasOpener(source, start))
                i = PipeTemplateTextV1.Read(source, start).End;
            else if (c == '"' && !countedReady)
            {
                bool closed = false;
                while (i < source.Length)
                {
                    char ch = source[i++];
                    if (ch == '"') { closed = true; break; }
                    if (ch == '\\' && i < source.Length) i++;
                    else if (char.IsControl(ch)) break;
                }
                if (!closed) throw new CompilerError("E_STDIO_LITERAL", "unterminated string literal");
            }
            else if (c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_')
                while (i < source.Length && (source[i] is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9' or '_')) i++;
            else if (c is >= '0' and <= '9')
                while (i < source.Length && (source[i] is >= '0' and <= '9' || (countedReady && source[i] == '_'))) i++;
            else if (c == '-' && i < source.Length && source[i] == '>') i++;
            else if (c is '=' or '>' && i < source.Length && source[i] == '=') i++;
            else if (!typedScalar && !countedReady && _tokens.Count >= 2 && _tokens[0] == "const" && _tokens[1] == "Pattern" &&
                c == '|' && i < source.Length && source[i] == '|') i++;
            else if (!typedScalar && !countedReady && _tokens.Count >= 2 && _tokens[0] == "const" && _tokens[1] == "Pattern" && c is '[' or ']') { }
            else if ((countedReady || typedScalar) && i < source.Length && ((c == '&' && source[i] == '&') || (c == '|' && source[i] == '|') || (c is '<' or '>' or '!' && source[i] == '='))) i++;
            else if (countedReady && c is '[' or ']') { }
            else if (c == '|' && i < source.Length && source[i] == '>') i++;
            else if (c == '<' && i < source.Length && source[i] == '|') i++;
            // Tokenize < so unsupported nominal ADT patterns reach the
            // typed E_UNSUPPORTED_TYPE gate; it is not a scalar operator.
            else if (!"(){}:;,+-*/^<>=.!".Contains(c) &&
                !(c == '?' && (typedScalar || (!countedReady && _tokens.Count > 0 && _tokens[0] is "define" or "constructor"))) &&
                !(!typedScalar && !countedReady && (c == '|' || c == '•')))
                throw new CompilerError("E_LEX", $"unsupported source character at {start}");
            // Only the contiguous seq! spelling is a sequence marker.
            // Do not absorb the start of != or turn separated bangs into keywords.
            if (source.AsSpan(start, i - start).SequenceEqual("seq".AsSpan())
                && i < source.Length && source[i] == '!'
                && (i + 1 == source.Length || source[i + 1] != '='))
                i++;
            string rawToken = source[start..i];
            if (countedReady && char.IsAsciiDigit(c))
            {
                if (rawToken.Length > 64) throw new CompilerError("E_COUNTED_READY_PROFILE", "integer literal limit");
                for (int j = 0; j < rawToken.Length; j++)
                    if (rawToken[j] == '_' && (j == 0 || j + 1 == rawToken.Length ||
                        !char.IsAsciiDigit(rawToken[j-1]) || !char.IsAsciiDigit(rawToken[j+1])))
                        throw new CompilerError("E_COUNTED_READY_PROFILE", "invalid integer literal separator");
                rawToken = rawToken.Replace("_", "", StringComparison.Ordinal);
            }
            _tokens.Add(Ores.Net.Compiler.PrimitiveSpelling.Resolve(rawToken,
                _tokens.Count > 0 && _tokens[^1] == "."));
            _offsets.Add(start);
            // The closed FP64 profile has independent cell, operation and
            // expression bounds and shares the 64 KiB byte limit above.
            if (_tokens.Count > (boundedFp64 ? 65536 : 8192))
                throw new CompilerError("E_LIMIT", boundedFp64 ? "FP64 token limit" : "8192 token limit");
        }
        _tokens.Add("<eof>");
        _offsets.Add(source.Length);
        // Recognize task syntax using real tokens, not comments or identifier
        // substrings. Only the explicitly pure inline subset below is lowered.
        // Independently scheduled children still require TaskScope, cancellation
        // and safe physical retirement; do not fake them with CLR blocking tasks.
        for (int index = 0; index + 1 < _tokens.Count; index++)
        {
            if ((_tokens[index] == "task" && _tokens[index + 1] is "{" or "<" &&
                 (index == 0 || _tokens[index - 1] != "sync")) ||
                (_tokens[index] == "do" && _tokens[index + 1] == "task"))
                throw new CompilerError("E_TASK_UNSUPPORTED",
                    "spawning tasks requires verified TaskScope, Future and cancellation");
        }
        // A resource constructor is never admitted by the scalar CIL profile.
        // Precompute matching generic delimiters in one bounded pass; this
        // avoids quadratic scans of repeated malformed Mutex< prefixes.
        var openAngles = new Stack<int>();
        var closeAngles = new Dictionary<int, int>();
        for (int index = 0; index < _tokens.Count; index++)
        {
            if (_tokens[index] == "<") openAngles.Push(index);
            else if (_tokens[index] == ">" && openAngles.Count > 0)
                closeAngles.Add(openAngles.Pop(), index);
        }
        for (int index = 0; index + 1 < _tokens.Count; index++)
        {
            if (_tokens[index] != "Mutex" || _tokens[index + 1] != "<" ||
                !closeAngles.TryGetValue(index + 1, out int closing) ||
                closing + 1 >= _tokens.Count || _tokens[closing + 1] != "(") continue;
            if (index == 0 || _tokens[index - 1] != "new")
                throw new CompilerError("E_NEW_REQUIRED",
                    "Mutex<T> is an opaque resource class: new Mutex<T>(value) is required");
            throw new CompilerError("E_LOCK_UNSUPPORTED",
                "CIL backend has no compiled MutexLease or asynchronous scheduler");
        }
    }
    // Peek can be the final <eof>, so check the bound before looking past it.
    private bool NameFirst => _position + 1 < _tokens.Count && _tokens[_position + 1] == ":";
    // One int parameter: `int a` and `a: int` mean the same, and a list may mix them.
    private string IntParameter()
    {
        bool nameFirst = NameFirst;
        if (!nameFirst) Require("int");
        string name = Name();
        if (nameFirst) { Require(":"); Require("int"); }
        return name;
    }
    private List<Function> ParseNamedStage()
    {
        Require("pub"); Require("fnc"); Require("main"); Require("("); Require(")");
        if (!Eat(":")) Require("->");
        Require("int"); Require("{");
        if (!Eat("return")) Require("^");
        Expression upstream=ParseExpr(2,0);
        // Explicit literal upstream; normalize the existing negative literal AST.
        if (upstream is Binary("-",Literal { Number:0 },Literal { Number:>=0 } magnitude))
            upstream=new Literal(-magnitude.Number);
        if (upstream is not Literal)
            throw new CompilerError("E_NAMED_STAGE_UPSTREAM", "literal integer upstream required");
        Require("|>"); Require("fnc");
        string self=Name();
        Require("(");string param=IntParameter();Require(")");
        if (self==param || self is "main" or "_" or "match" or "on" or "over" or "end" or "when"
            || param is "_" or "match" or "on" or "over" or "end" or "when")
            throw new CompilerError("E_NAMED_STAGE_NAME", "invalid self or parameter identity");
        if (!Eat(":")) Require("->");
        Require("int");Require("{");
        if (!Eat("return")) Require("^");
        int start=_position;
        Expression expression=ParseExpr(0,0);
        if (_tokens.Skip(start).Take(_position-start).Any(t=>t is "|>" or "<|"))
            throw new CompilerError("E_NAMED_STAGE_NESTED_PIPE", "nested pipeline unavailable");
        int budget=0;
        expression=NamedStage.Close(expression,param,self,ref budget);
        Eat(";");Require("}");Eat(";");Require("}");
        if (Peek!="<eof>")
            throw new CompilerError("E_NAMED_STAGE_TRAILING", "standalone main required");
        return [new Function("main",[],CheckedType.Int,[new ReturnStmt(new Call(NamedStage.Identity,[upstream]))]),
            new Function(NamedStage.Identity,[param],CheckedType.Int,[new ReturnStmt(expression)], CompilerGenerated:true)];
    }

    // Token-only admission for one nonescaping standalone scalar callable.
    // New punctuation is not a general expression operator.
    private bool LeadingLambdaAhead() => Enumerable.Range(0, Math.Max(0, _tokens.Count-4))
        .Any(i => _tokens[i] == "const" && _tokens[i+2] == "=" &&
            (_tokens[i+3] == "<" || _tokens[i+4] == "•"));

    private List<Function> ParseLeadingLambda()
    {
        const string target = "$leading_scalar_lambda";
        CompilerError Deny(string why) => new("E_LEADING_LAMBDA", why);
        Require("pub"); Require("fnc"); Require("main"); Require("("); Require(")");
        if (!Eat(":")) Require("->");
        Require("int"); Require("{");
        HashSet<string> locals = new(StringComparer.Ordinal);
        List<Statement> body = [];
        string BindingName()
        {
            string n = Name();
            if (n is "main" or "_" or "self" or "arguments" or "match" or "end")
                throw Deny("invalid binding name");
            return n;
        }
        Literal SignedLiteral()
        {
            bool negative = Eat("-");
            string raw = Peek;
            if (raw.Length == 0 || !raw.All(char.IsAsciiDigit) ||
                !long.TryParse((negative ? "-" : "")+raw, NumberStyles.AllowLeadingSign,
                    CultureInfo.InvariantCulture, out long n))
                throw Deny("expected signed i64 literal");
            _position++;
            return new Literal(n);
        }
        string callable;
        while (true)
        {
            Require("const");
            string n = BindingName();
            if (locals.Contains(n)) throw Deny("duplicate local");
            Require("=");
            if (Peek == "<" || Peek == "int")
            {
                callable = n;
                if (Eat("<")) { Require("int"); Require(">"); }
                else { Require("int"); Require("•"); }
                break;
            }
            if (locals.Count >= 4) throw Deny("capture local limit");
            var literal = SignedLiteral(); Require(";");
            locals.Add(n);
            body.Add(new LocalBinding(n,literal));
        }
        List<string> formals = [];
        Require("|");
        if (!Eat("|"))
        {
            do
            {
                string n;
                if (Eat("int")) n = BindingName();
                else { n = BindingName(); Require(":"); Require("int"); }
                if (formals.Count >= 8 || formals.Contains(n))
                    throw Deny("duplicate or excess formal");
                formals.Add(n);
            } while (Eat(","));
            Require("|");
        }
        Require("->");
        bool block = Eat("{"); if (block) Require("return");
        List<string> captures = [];
        int budget = 0;
        Expression Scalar(bool allowNames, int min=0, int depth=0)
        {
            if (++budget > 128 || depth > 16) throw Deny("scalar expression budget");
            Expression left;
            if (Eat("(")) { left=Scalar(allowNames,0,depth+1); Require(")"); }
            else if (Peek == "-" && _position+1 < _tokens.Count &&
                _tokens[_position+1] == "9223372036854775808")
                left=SignedLiteral();
            else if (Eat("-")) left=new Binary("-",new Literal(0),Scalar(allowNames,30,depth+1));
            else if (Peek.Length > 0 && char.IsAsciiDigit(Peek[0])) left=SignedLiteral();
            else if (allowNames)
            {
                string n=BindingName();
                if (!formals.Contains(n))
                {
                    if (!locals.Contains(n)) throw Deny("unknown capture");
                    if (!captures.Contains(n)) captures.Add(n);
                }
                left=new Arg(n);
            }
            else throw Deny("arguments must be closed scalar arithmetic");
            while (true)
            {
                int precedence=Peek=="*" ? 20 : Peek is "+" or "-" ? 10 : -1;
                if (precedence<min) return left;
                if (++budget>128) throw Deny("scalar expression budget");
                string op=Peek; _position++;
                left=new Binary(op,left,Scalar(allowNames,precedence+1,depth+1));
            }
        }
        var result=Scalar(true);
        if (block) { Require(";"); Require("}"); }
        Require(";"); Require("return");
        budget=0;
        int calls=0;
        Expression Terminal(int min=0, int depth=0, bool argument=false)
        {
            if (++budget>128 || depth>16) throw Deny("terminal expression budget");
            Expression left;
            if (Eat("(")) { left=Terminal(0,depth+1,argument); Require(")"); }
            else if (Peek=="-" && _position+1<_tokens.Count &&
                _tokens[_position+1]=="9223372036854775808") left=SignedLiteral();
            else if (Eat("-")) left=new Binary("-",new Literal(0),Terminal(30,depth+1,argument));
            else if (Peek.Length>0 && char.IsAsciiDigit(Peek[0])) left=SignedLiteral();
            else
            {
                if (argument && Peek!=callable) throw Deny("arguments must be closed scalar arithmetic");
                if (Name()!=callable) throw Deny("terminal direct call required");
                if (++calls>16) throw Deny("call count limit");
                Require("(");
                List<Expression> args=[];
                for (int i=0;i<formals.Count;i++)
                {
                    if (i>0) Require(",");
                    // Nested direct calls use the same checked terminal AST and
                    // shared depth, expression and call budgets as the caller.
                    args.Add(Terminal(0,depth+1,true));
                }
                Require(")");
                args.AddRange(captures.Select(n=>(Expression)new Arg(n)));
                left=new Call(target,args);
            }
            while (true)
            {
                int precedence=Peek=="*" ? 20 : Peek is "+" or "-" ? 10 : -1;
                if (precedence<min) return left;
                if (++budget>128) throw Deny("terminal expression budget");
                string op=Peek; _position++;
                left=new Binary(op,left,Terminal(precedence+1,depth+1,argument));
            }
        }
        var answer=Terminal();
        Require(";"); Require("}");
        if (calls==0) throw Deny("unused callable");
        if (Peek!="<eof>" || formals.Count+captures.Count>8)
            throw Deny("standalone main and bounded scalar signature required");
        body.Add(new ReturnStmt(answer));
        return [new Function("main",[],CheckedType.Int,body),
            new Function(target,formals.Concat(captures).ToList(),CheckedType.Int,
                [new ReturnStmt(result)],CompilerGenerated:true)];
    }

    internal List<Function> Parse()
    {
        for (int i = 0; i + 1 < _tokens.Count; i++)
            if (_tokens[i] == "define" && _tokens[i + 1] == "class")
                return ParseReceiverUnit();
        if (Peek is "define" or "constructor")
            for (int i = 1; i + 3 < _tokens.Count; i++)
                if (_tokens[i] == ":" && _tokens[i + 1] == ":" && _tokens[i + 2] == "make"
                    && _tokens[i + 3] is "(" or "{")
                    return new ClosedStructs(_tokens, _offsets, _source).Parse();
        return ParseCore(false);
    }

    // Explicit bounded, side-effect-free typed scalar profile. It neither
    // invokes the legacy rewrite adapters nor extends their admission.
    internal List<Function> ParseTypedScalar()
    {
        // Closed file-local aliases are resolved before constructing any
        // callable signature. The ordinary typed CIL checker still owns all
        // argument, condition and return checks.
        Dictionary<string, string> aliases = new(StringComparer.Ordinal);
        Dictionary<string, CheckedType> resolved = new(StringComparer.Ordinal);
        bool AliasName(string name) => name.Length is > 0 and <= 64
            && name[0] is >= 'A' and <= 'Z'
            && name.All(c => char.IsAsciiLetterOrDigit(c) || c == '_')
            && name is not ("Int" or "Integer" or "Bool" or "Boolean" or "String" or "Float"
                or "Double" or "Array" or "Pair" or "Tuple" or "Record" or "Map" or "Option"
                or "Result" or "Future" or "Task" or "ActorRef" or "RawPointer" or "Storage" or "Mutex");
        while (Eat("denote"))
        {
            Require("type");
            if (aliases.Count >= 64) throw new CompilerError("E_DENOTE_LIMIT", "64 aliases");
            string name = Peek;
            if (!AliasName(name)) throw new CompilerError("E_DENOTE_NAME", "expected scalar alias name");
            _position++;
            Require("=");
            string target = Peek;
            if (target != "int" && target != "bool" && !AliasName(target))
                throw new CompilerError("E_DENOTE_UNKNOWN", "expected scalar target");
            _position++;
            Require(";");
            if (!aliases.TryAdd(name, target))
                throw new CompilerError("E_DENOTE_DUPLICATE", name);
        }
        foreach (string root in aliases.Keys)
        {
            HashSet<string> seen = new(StringComparer.Ordinal);
            string cursor = root;
            while (cursor != "int" && cursor != "bool")
            {
                if (!seen.Add(cursor)) throw new CompilerError("E_DENOTE_CYCLE", root);
                if (!aliases.TryGetValue(cursor, out string? next))
                    throw new CompilerError("E_DENOTE_UNKNOWN", cursor);
                cursor = next;
            }
            resolved.Add(root, cursor == "int" ? CheckedType.Int : CheckedType.Bool);
        }
        CheckedType Type()
        {
            if (Eat("int")) return CheckedType.Int;
            if (Eat("bool")) return CheckedType.Bool;
            if (resolved.TryGetValue(Peek, out CheckedType type))
            {
                _position++;
                return type;
            }
            throw new CompilerError("E_TYPE", "expected int, bool or resolved scalar alias");
        }
        FindTypedClasses(AliasName, aliases);
        string Identifier()
        {
            string n = Name();
            if (n is "if" or "ifnot" or "unless" or "elif" or "then" or "fi" or "else" or "eq" or "neq" or "and" or "or" or "not" or "loop" or "while" or "do" or "done")
                throw new CompilerError("E_NAME", "reserved typed scalar token");
            return n;
        }
        Expression Arm(int depth)
        {
            if (depth > 16) throw new CompilerError("E_LIMIT", "typed arm depth");
            if (Peek is "else" or "elif" or "fi" or "return" or "do" or "let" or "set")
                throw new CompilerError("E_VALUE_ARM", "expected a pure tail expression");
            if (Eat("const"))
            {
                Require("int");
                string key = Identifier();
                if (_instances.ContainsKey(key)) throw new CompilerError("E_DUP_LOCAL", key);
                Require("="); var init = Expr(0, depth); Require(";");
                return new ArmLet(key, init, Arm(depth + 1));
            }
            var value = Expr(0, depth);
            if (Eat(",")) return new Sequence([value, Arm(depth + 1)]);
            if (Eat(";") && Peek is not ("else" or "elif" or "fi"))
                return new Sequence([value, Arm(depth + 1)]);
            return value;
        }
        Expression Chain(int depth, bool invert)
        {
            if (depth > 16) throw new CompilerError("E_LIMIT", "typed conditional depth");
            var condition = Expr(0, depth);
            if (invert) condition = new BooleanNot(condition);
            Require("then");
            var yes = Arm(depth);
            if (Eat("elif")) return new ValueIf(condition, yes, Chain(depth + 1, false));
            Require("else");
            return new ValueIf(condition, yes, Arm(depth));
        }
        Expression Expr(int min, int depth)
        {
            if (depth > 16) throw new CompilerError("E_LIMIT", "typed expression nesting");
            Expression left;
            if (Peek is "if" or "ifnot" or "unless")
            {
                bool invert = Peek != "if"; _position++;
                left = Chain(depth + 1, invert);
                Require("fi");
            }
            else if (Eat("(")) { left = Expr(0, depth + 1); Require(")"); }
            else if (Eat("!")) left = new BooleanNot(Expr(50, depth + 1));
            else if (Eat("-"))
            {
                if (Eat("9223372036854775808")) left = new Literal(long.MinValue);
                else left = new Binary("-", new Literal(0), Expr(50, depth + 1));
            }
            else if (Eat("true")) left = new BoolLiteral(true);
            else if (Eat("false")) left = new BoolLiteral(false);
            else if (Peek.Length != 0 && Peek[0] is >= '0' and <= '9')
            {
                string raw = Peek; _position++;
                if (!long.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out long value))
                    throw new CompilerError("E_LITERAL", "64-bit signed literal overflow");
                left = new Literal(value);
            }
            else if (Eat("Integer"))
            {
                Require("."); Require(Binary.DivTrunc); Require("(");
                var dividend = Expr(0, depth + 1); Require(",");
                left = new Binary(Binary.DivTrunc, dividend, Expr(0, depth + 1)); Require(")");
            }
            else if (Peek.StartsWith('"'))
                throw new CompilerError("E_UNSUPPORTED_TYPE", "a string is not a typed scalar");
            else if (AtNewInstance) left = ReadMethodCall(NewInstance(), Identifier, () => Arguments(depth));
            else
            {
                string name = Identifier();
                if (_instances.TryGetValue(name, out string? className))
                    left = ReadMethodCall(className, Identifier, () => Arguments(depth));
                else if (!Eat("(")) left = new Arg(name);
                else left = new Call(name, Arguments(depth));
            }
            while (true)
            {
                int precedence = Peek switch
                {
                    "||" => 1, "&&" => 2, "eq" or "==" or "neq" or "!=" => 3,
                    "<" or "<=" or ">" or ">=" => 4, "+" or "-" => 10, "*" or "/" => 20, _ => -1
                };
                if (min == 0 && Eat("?"))
                {
                    var yes = Expr(0, depth + 1); Require(":");
                    return new ValueIf(left, yes, Expr(0, depth + 1));
                }
                if (precedence < min) return left;
                string op = Peek; _position++;
                left = new Binary(op, left, Expr(precedence + 1, depth + 1));
            }
        }
        // The arguments of a call, after its "(".
        List<Expression> Arguments(int depth)
        {
            List<Expression> args = [];
            if (Peek != ")") do
            {
                if (args.Count == 8) throw new CompilerError("E_LIMIT", "8 arguments");
                args.Add(Expr(0, depth + 1));
            } while (Eat(","));
            Require(")");
            return args;
        }
        List<Function> result = [];
        while (Peek != "<eof>")
        {
            if (EatTypedClass()) continue;
            _instances.Clear(); _methodClass = null;
            bool exposed = Eat("pub");
            if (Eat("mtd")) ReadReceiver();
            else if (!Eat("routine")) Require("fnc");
            string name = Identifier(); Require("(");
            List<string> args = []; List<CheckedType> types = [];
            if (Peek != ")") do
            {
                if (args.Count == 8) throw new CompilerError("E_LIMIT", "8 parameters");
                // `a: int` and `int a` mean the same, and one list may mix them.
                bool nameFirst = NameFirst;
                if (!nameFirst) types.Add(Type());
                string arg = Identifier();
                if (nameFirst) { Require(":"); types.Add(Type()); }
                if (args.Contains(arg) || _instances.ContainsKey(arg)) throw new CompilerError("E_DUP_PARAM", arg);
                args.Add(arg);
            } while (Eat(","));
            Require(")");
            if (!Eat("->")) Require(":");
            var ret = Eat("void") ? CheckedType.Void : Type();
            if (_methodClass is not null)
            {
                name = MethodSymbol(_methodClass, name, args.Count);
                _typedMethods.TryAdd(name, exposed);
            }
            if (result.Any(f => f.Name == name))
                throw new CompilerError("E_DUP_FUNCTION", $"duplicate declaration of {name}");
            Require("{");
            int remaining = 64, locals = 0;
            bool SameLine(int a, int b) => _source.AsSpan(_offsets[a], _offsets[b] - _offsets[a]).IndexOfAny('\r','\n') < 0;
            bool Prefix() => Peek == "do" && _tokens[_position+1] is ("if" or "ifnot" or "unless")
                && SameLine(_position, _position+1);
            TypedIfStmt Keyword(Expression test, bool imperative, int depth)
            {
                var yes = Block(depth + 1, true);
                List<Statement>? no = null;
                if (Eat("elif"))
                {
                    var next = Expr(0, 0);
                    Require(imperative ? "do" : "then");
                    no = [Keyword(next, imperative, depth + 1)];
                }
                else if (Eat("else"))
                {
                    if (imperative && Peek == "do" && SameLine(_position-1, _position) && !Prefix()) _position++;
                    no = Block(depth + 1, true);
                }
                return new TypedIfStmt(test, yes, no);
            }
            List<Statement> Block(int depth, bool keyword = false)
            {
                if (depth > 16) throw new CompilerError("E_LIMIT", "typed statement nesting");
                List<Statement> statements = [];
                while (Peek != "}" && !(keyword && Peek is ("elif" or "else" or "fi")))
                {
                    if (remaining-- <= 0) throw new CompilerError("E_LIMIT", "64 statements");
                    if (TypedIfStmt.Returns(statements))
                        throw new CompilerError("E_PARSE", "statement after terminal return");
                    if (depth == 0 && AtInstanceLocal())
                        ReadInstanceLocal(Identifier, n => args.Contains(n) || _instances.ContainsKey(n) ||
                            statements.Any(s => s is LocalBinding local && local.Name == n));
                    else if (depth == 0 && (Eat("const") || (_localLimit > 4 && Eat("val"))))
                    {
                        if (++locals > _localLimit) throw new CompilerError("E_LIMIT", $"{_localLimit} local bindings per function");
                        Require("int"); string key = Identifier(); Require("=");
                        if (_instances.ContainsKey(key)) throw new CompilerError("E_DUP_LOCAL", key);
                        statements.Add(new LocalBinding(key, Expr(0, 0))); Require(";");
                    }
                    else if (Prefix() || Peek is "if" or "ifnot" or "unless")
                    {
                        bool prefix = Eat("do");
                        bool invert = Peek != "if"; _position++;
                        var condition = Expr(0, 0);
                        if (invert) condition = new BooleanNot(condition);
                        if (!prefix && Eat("{"))
                        {
                            var yes = Block(depth + 1);
                            List<Statement>? no = null;
                            if (Eat("else")) { Require("{"); no = Block(depth + 1); }
                            statements.Add(new TypedIfStmt(condition, yes, no));
                        }
                        else
                        {
                            bool imperative = !prefix && Eat("do");
                            if (!imperative) Require("then");
                            var branch = Keyword(condition, imperative, depth);
                            // Keep the historical single-return guard diagnostic and lowering.
                            if (!prefix && !imperative && branch.No == null &&
                                branch.Yes is [ReturnStmt terminal])
                                statements.Add(new ConditionalReturnStmt(condition, terminal.Value));
                            else statements.Add(branch);
                            Require("fi");
                        }
                    }
                    else if (AtNewInstance || Peek is not ("return" or "<eof>") && _tokens[_position + 1] is "(" or ".")
                    {
                        string? callee = AtNewInstance ? null : Identifier();
                        Call call;
                        if (callee is null) call = ReadMethodCall(NewInstance(), Identifier, () => Arguments(0));
                        else if (_instances.TryGetValue(callee, out string? className))
                            call = ReadMethodCall(className, Identifier, () => Arguments(0));
                        else { Require("("); call = new Call(callee, Arguments(0)); }
                        statements.Add(new CallStmt(call)); Require(";");
                    }
                    else
                    {
                        Require("return");
                        if (ret == CheckedType.Void)
                        {
                            if (Peek != ";") throw new CompilerError("E_RETURN_TYPE", "a void function returns no value");
                            statements.Add(new VoidReturnStmt());
                        }
                        else statements.Add(new ReturnStmt(Expr(0, 0)));
                        Require(";");
                    }
                }
                if (!keyword) Require("}");
                return statements;
            }
            List<Statement> body = Block(0);
            if (!TypedIfStmt.Returns(body))
            {
                if (ret != CheckedType.Void)
                    throw new CompilerError("E_PARSE", "function requires a return on every path");
                body.Add(new VoidReturnStmt());
            }
            result.Add(new Function(name,args,ret,body,ParameterTypes:types.AsReadOnly()));
            if (result.Count > 64) throw new CompilerError("E_LIMIT", "64 functions");
        }
        CheckMethodAccess();
        return result;
    }

    // Preserve declaration identity: never project an erased namespace or
    // source-synthesized helper as if it were a user callable.
    internal List<Function> ParseIndexDeclarations() => ParseCore(true);

    // A fresh local with no escaping references or observable allocation.
    // Reduce only after checking the entire getter and its only call.
    private List<Function> ParseGroupedGetter()
    {
        string Member()
        {
            string id = Name();
            if (id is "self" or "impl" or "mtd" or "new" or "end" or "as" or "class"
                or "struct" or "init" or "constructor" or "main" or "private" or "_")
                throw new CompilerError("E_IMPL_NAME", id);
            return id;
        }
        bool value = Eat("define");
        if (value) Require("struct");
        else { Require("declare"); Require("class"); }
        string owner = Peek;
        if (owner.Length is 0 or > 64 || !char.IsAsciiLetterUpper(owner[0])
            || owner is "Int" or "Bool" or "String" or "ActorRef" or "Array" or "Option" or "Result")
            throw new CompilerError("E_IMPL_OWNER", owner);
        _position++;
        string field = "";
        if (value) {
            Require("as"); Require("pub"); field = Member();
            Require(":"); Require("int"); Require(";"); Require("end");
        } else Require(";");
        Require("impl"); Require(owner); Require("as"); Require("pub"); Require("mtd");
        string method = Member();
        if (field == method) throw new CompilerError("E_IMPL_DUPLICATE", method);
        Require("("); Require(")"); Require(":"); Require("int"); Require("{"); Require("return");
        long Scalar()
        {
            if (!long.TryParse(Peek, NumberStyles.None, CultureInfo.InvariantCulture, out long n))
                throw new CompilerError("E_IMPL_INTEGER", "expected nonnegative i64");
            _position++;
            return n;
        }
        long scalar = 0;
        if (value) { Require("self"); Require("."); Require(field); }
        else scalar = Scalar();
        Require(";"); Require("}"); Require("end");
        Require("pub"); Require("fnc"); Require("main"); Require("("); Require(")");
        Require(":"); Require("int"); Require("{"); Require("val");
        string local = Member();
        Require("=");
        if (value) {
            Require(owner); Require("{"); Require(field); Require(":"); scalar = Scalar(); Require("}");
        } else { Require("new"); Require(owner); Require("("); Require(")"); }
        Require(";"); Require("return"); Require(local); Require("."); Require(method);
        Require("("); Require(")"); Require(";"); Require("}"); Require("<eof>");
        return new Parser("pub fnc main(): int { return " +
            scalar.ToString(CultureInfo.InvariantCulture) + "; }").Parse();
    }

    private List<Function> ParseCore(bool indexDeclarations)
    {
        if (!indexDeclarations && _tokens.Count > 2 && _tokens.Contains("impl") &&
            ((Peek == "declare" && _tokens[1] == "class") || (Peek == "define" && _tokens[1] == "struct")))
            return ParseGroupedGetter();
        _matcherProfile = _tokens.Count >= 3 && _tokens[0] == "const" && _tokens[1] == "Pattern";
        if (_matcherProfile)
        {
            if (indexDeclarations) throw new CompilerError("E_INDEX_PROFILE", "matcher descriptor profile changes declaration identity");
            ReadMatcherPrelude();
            // Other specialized source adapters do not share this descriptor environment.
            // Reject their tokens instead of silently dispatching into a different parser.
            if (_tokens.Skip(_position).Any(t => t is "|" or "||" or "•" or "Pointer" or "RawPointer"
                    or "Storage" or "use" or "namespace" or "record" or "struct" or "define" or "|>" or "<|"))
                throw new CompilerError("E_PATTERN_PROFILE", "unsupported syntax outside closed matcher prelude");
        }
        if (!_matcherProfile && LeadingLambdaAhead())
        {
            if (indexDeclarations) throw new CompilerError("E_INDEX_PROFILE", "generated callable identity");
            return ParseLeadingLambda();
        }
        if (!_matcherProfile && _tokens.Any(t => t is "|" or "•"))
            throw new CompilerError("E_LEX", "lambda punctuation outside leading scalar profile");
        if (indexDeclarations && (_tokens.Any(t => t is "use" or "namespace" or "Pointer" or "RawPointer") ||
            Enumerable.Range(0, _tokens.Count - 1).Any(i => _tokens[i] == "|>" && _tokens[i + 1] == "fnc")))
            throw new CompilerError("E_INDEX_PROFILE", "expected unrewritten root scalar declarations");
        for (int i=0;i+1<_tokens.Count;i++)
            if (_tokens[i]=="|>" && _tokens[i+1]=="fnc")
                return ParseNamedStage();
        // Authenticate the unmodified lexical stream before other lowering can alter token offsets.
        if (_tokens.Contains("Storage", StringComparer.Ordinal) && _tokens.Contains("RawPointer", StringComparer.Ordinal))
            return ParsePointPlacement();
        if (_tokens.Contains("RawPointer", StringComparer.Ordinal))
            return ParseReusableSlot();
        var records = _matcherProfile ? null : NominalRecordSource.Lower(_tokens);
        if (indexDeclarations && records is not null)
            throw new CompilerError("E_INDEX_PROFILE", "nominal record lowering changes declaration identity");
        if (records is not null) { _originalTokenStream = false; _tokens.Clear(); _tokens.AddRange(records); }
        var contextual = _matcherProfile ? null : ContextualIntSource.Lower(_tokens);
        if (indexDeclarations && contextual is not null)
            throw new CompilerError("E_INDEX_PROFILE", "contextual lowering changes declaration identity");
        if (contextual is not null) { _originalTokenStream = false; _tokens.Clear(); _tokens.AddRange(contextual); }
        // A lexed Pointer token is admitted only by the closed local read-lease profile.
        if (_tokens.Contains("Pointer", StringComparer.Ordinal))
        {
            if (Peek == "fnc")
            {
                Function? readonlyHelper = null, mutableHelper = null;
                while (Peek == "fnc")
                {
                    if (_position + 3 >= _tokens.Count)
                        throw new CompilerError("E_POINTER_PROFILE", "incomplete helper");
                    if (_tokens[_position + 3] == "mut")
                    {
                        if (mutableHelper != null) throw new CompilerError("E_POINTER_ALIAS", "excess mutable helper");
                        mutableHelper = ParseMutablePointerHelper();
                    }
                    else
                    {
                        if (readonlyHelper != null) throw new CompilerError("E_POINTER_ALIAS", "excess readonly helper");
                        readonlyHelper = ParseReadonlyPointerHelper();
                    }
                    if (readonlyHelper != null && mutableHelper != null && readonlyHelper.Name == mutableHelper.Name)
                        throw new CompilerError("E_POINTER_ALIAS", "duplicate helper identity");
                }
                return ParseOwnedScalarPointer(readonlyHelper, mutableHelper);
            }
            return _tokens.Count > 10 && _tokens[8] == "let" && _tokens[9] == "mut" && _tokens[10] == "Pointer"
                ? ParseOwnedScalarPointer() : ParseBorrowedLocalPointer();
        }
        // File-scoped namespace metadata is distinct from a module/import.
        // It may occur exactly once, and only before any declarations.
        bool hasNamespace = false;
        if (Eat("use"))
        {
            Require("namespace");
            _ = Name();
            Require(";");
            hasNamespace = true;
        }
        List<Function> result = [];
        while (Peek != "<eof>")
        {
            if (Peek == "use" || Peek == "namespace")
                throw new CompilerError(
                    hasNamespace ? "E_NAMESPACE_DUPLICATE" : "E_NAMESPACE_HEADER_ORDER",
                    "namespace headers must occur exactly once at the start of the source file");
            Eat("pub"); Require("fnc");
            string name = Name();
            Require("(");
            List<string> args = [];
            if (Peek != ")") do
            {
                var arg = IntParameter();
                if (args.Contains(arg)) throw new CompilerError("E_DUP_PARAM", arg);
                args.Add(arg);
                if (args.Count > 8) throw new CompilerError("E_LIMIT", "8 parameter limit");
            } while (Eat(","));
            Require(")");
            bool colonReturn = Eat(":");
            if (!colonReturn) Require("->");
            CheckedType returnType = Eat("int") ? CheckedType.Int :
                Eat("float") ? CheckedType.Float :
                throw new CompilerError("E_RETURN_TYPE", "expected int or float return type");
            bool arrow = colonReturn && Eat("->");
            List<Statement> statements = [];
            if (arrow && Peek != "{")
            {
                statements.Add(new ReturnStmt(ParseExpr(0, 0)));
                Require(";");
                result.Add(new Function(name, args, returnType, statements));
                if (result.Count > 64) throw new CompilerError("E_LIMIT", "64 function limit");
                continue;
            }
            Require("{");
            int localCount = 0;
            bool outputStarted = false;
            while (Peek != "}" && Peek != "<eof>")
            {
                if (statements.Count >= 64)
                    throw new CompilerError("E_LIMIT", "64 function statement limit");
                if (EatReturnMarker())
                {
                    var expression = ParseReturnExpr();
                    if (!Eat(";") && expression is not ValueMatch)
                        throw new CompilerError("E_PARSE", "expected ; after return");
                    statements.Add(new ReturnStmt(expression));
                    if (Peek != "}")
                        throw new CompilerError("E_RETURN", "statements after final return are forbidden");
                    break;
                }
                if (Eat("do"))
                {
                    if (Peek != "sync") throw new CompilerError("E_TASK_UNSUPPORTED", "do task requires TaskScope");
                    statements.Add(new InlineTaskStmt(ParseInlineTask(0, requireVoid: true)));
                    Eat(";");
                    continue;
                }
                if (Peek == "sync") throw new CompilerError("E_SYNTAX", "standalone sync task statement requires do");
                if (Peek is "val" or "const" or "int")
                {
                    if (outputStarted) throw new CompilerError("E_PARSE", "locals must precede output");
                    if (localCount++ >= 4) throw new CompilerError("E_LIMIT", "4 local bindings per function");
                    // Canonical const and type-first int bindings share the
                    // existing immutable checked-i64 local slot. No folding,
                    // mutation, shadowing or new source type is implied.
                    bool typeFirst = Eat("int");
                    if (!typeFirst)
                    {
                        if (Eat("const")) typeFirst = Eat("int");
                        else Require("val");
                    }
                    var localName = Name();
                    if (!typeFirst && Eat(":")) Require("int");
                    Require("=");
                    var initializer = ParseExpr(0, 0);
                    Require(";");
                    statements.Add(new LocalBinding(localName, initializer));
                    continue;
                }
                if (Peek is "stdio" or "process")
                {
                    outputStarted = true;
                    string root = Peek;
                    _position++;
                    Require(".");
                    // Closed literal endpoint profile. Keep metadata as a
                    // distinct checked logical target even when the trusted
                    // hosted CIL profile physically falls back to stderr.
                    StdioTarget? endpoint = (root, Peek) switch
                    {
                        ("stdio", "out") or ("process", "stdout") => StdioTarget.Stdout,
                        ("stdio", "err") or ("process", "stderr") => StdioTarget.Stderr,
                        ("stdio", "meta") or ("process", "stdmeta") => StdioTarget.Metadata,
                        _ => null
                    };
                    if (endpoint is StdioTarget target)
                    {
                        _position++;
                        Require(".");
                        string op = Peek;
                        if (op is not ("write" or "write_line"))
                            throw new CompilerError("E_STDIO", "unsupported direct output endpoint member");
                        _position++;
                        Require("(");
                        if (!Peek.StartsWith('"'))
                            throw new CompilerError("E_STDIO_LITERAL", "one static string literal required");
                        string value;
                        try
                        {
                            value = System.Text.Json.JsonSerializer.Deserialize<string>(Peek)
                                ?? throw new CompilerError("E_STDIO_LITERAL", "invalid string");
                        }
                        catch (System.Text.Json.JsonException)
                        { throw new CompilerError("E_STDIO_LITERAL", "invalid string escape"); }
                        _position++;
                        Require(")");
                        Require(";");
                        statements.Add(new PrintRecord(value + (op == "write_line" ? "\n" : ""), target));
                        continue;
                    }
                    if (root != "stdio")
                        throw new CompilerError("E_STDIO", "unsupported direct process endpoint");
                    string mode = Peek;
                    if (mode is not ("print" or "println" or "log"))
                        throw new CompilerError("E_STDIO", "unsupported direct stdio member");
                    _position++;
                    Require("(");
                    List<object> values = [];
                    bool legacyDynamic = false;
                    if (!Eat(")"))
                    {
                        do
                        {
                            if (values.Count == 32) throw new CompilerError("E_STDIO_ARITY", "32 argument limit");
                            if (PipeTemplateTextV1.HasOpener(Peek, 0))
                            {
                                var literal = PipeTemplateTextV1.Read(Peek, 0);
                                if (literal.End != Peek.Length) throw new CompilerError("E_STDIO_LITERAL", "invalid template token");
                                values.Add(literal.Holes.Count == 0 ? (object)literal.Text : new PrintTemplateRecord(literal.Segments, literal.Holes, mode != "print"));
                                _position++;
                            }
                            else if (Peek.StartsWith('"'))
                            {
                                try
                                {
                                    values.Add(System.Text.Json.JsonSerializer.Deserialize<string>(Peek)
                                        ?? throw new CompilerError("E_STDIO_LITERAL", "invalid string"));
                                }
                                catch (System.Text.Json.JsonException)
                                { throw new CompilerError("E_STDIO_LITERAL", "invalid string escape"); }
                                _position++;
                            }
                            else if (Eat("true")) values.Add(new BoolLiteral(true));
                            else if (Eat("false")) values.Add(new BoolLiteral(false));
                            else
                            {
                                int start = _position;
                                var expression = ParseExpr(0, 0);
                                bool literal = (_position == start + 1 && _tokens[start].All(char.IsAsciiDigit))
                                    || (_position == start + 2 && _tokens[start] == "-"
                                        && _tokens[start + 1].All(char.IsAsciiDigit));
                                if (!literal)
                                {
                                    // Only the legacy one-int println may accept runtime expressions.
                                    if (mode != "println" || values.Count != 0 || Peek != ")")
                                        throw new CompilerError("E_STDIO_LITERAL", "static scalar literal required");
                                    statements.Add(new PrintLine(expression));
                                    legacyDynamic = true;
                                    break;
                                }
                                values.Add(expression);
                            }
                        } while (Eat(","));
                        Require(")");
                    }
                    Require(";");
                    if (legacyDynamic) continue;
                    if (values.Any(v => v is PrintTemplateRecord))
                    {
                        if (values.Count != 1 || values[0] is not PrintTemplateRecord template)
                            throw new CompilerError("E_PIPE_TEMPLATE_PROFILE", "one direct dynamic template operand required");
                        statements.Add(template);
                        continue;
                    }
                    List<string> parts = [];
                    foreach (object value in values)
                        parts.Add(value switch
                        {
                            string str => str,
                            Literal n => n.Number.ToString(CultureInfo.InvariantCulture),
                            BoolLiteral b => b.Value ? "true" : "false",
                            Binary("-", Literal { Number: 0 }, Literal { Number: >= 0 } n)
                                => (-n.Number).ToString(CultureInfo.InvariantCulture),
                            _ => throw new CompilerError("E_STDIO_LITERAL", "static scalar literal required")
                        });
                    string record = string.Join(mode == "log" ? " " : "", parts) + (mode == "print" ? "" : "\n");
                    statements.Add(new PrintRecord(record));
                    continue;
                }
                throw new CompilerError("E_PARSE", "unsupported function statement");
            }
            if (statements.Count == 0 || statements[^1] is not ReturnStmt)
                throw new CompilerError("E_PARSE", "function requires a final return");
            Require("}");
            result.Add(new Function(name, args, returnType, statements));
            if (result.Count > 64) throw new CompilerError("E_LIMIT", "64 function limit");
        }
        // Only the closed nominal Record adapter may introduce these helper
        // definitions; ordinary user functions retain their existing metadata.
        if (records is not null)
            result = result.Select(f => f.Name == "main" ? f : f with { CompilerGenerated = true }).ToList();
        return result;
    }
    private void PointerNeed(string spelling, string code = "E_POINTER_PROFILE")
    {
        if (!Eat(spelling))
            throw new CompilerError(code, $"expected {spelling}; got {Peek}");
    }

    private string PointerName()
    {
        string name;
        try { name = Name(); }
        catch (CompilerError e) when (e.Code == "E_NAME")
        {
            throw new CompilerError("E_POINTER_NAME", e.Message);
        }
        if (name is "main" or "rt" or "ref" or "deref" or "unref" or
                "Pointer" or "val" or "let" or "return" or "fnc")
            throw new CompilerError("E_POINTER_NAME", "reserved pointer place or handle name");
        return name;
    }

    private void PointerOperation(string name)
    {
        if (Eat("rt"))
        {
            PointerNeed(name, "E_POINTER_SYNTAX");
            return;
        }
        int offset = _offsets[_position];
        PointerNeed(name, "E_POINTER_SYNTAX");
        if (Peek != "!" || _offsets[_position] != offset + name.Length)
            throw new CompilerError("E_POINTER_SYNTAX",
                $"ownership {name}! operator must have an adjacent bang");
        _position++; // !
    }

    // Closed, statically bounded Copy-i64 owning region. Every store is
    // evaluated exactly once into a fresh ordinary CIL local. The owner and
    // its nonescaping cells disappear after source-order lifetime proof.
    // The four-local budget is the existing direct CIL scalar ABI limit.
    private Function ParseReadonlyPointerHelper()
    {
        // This is a closed proof of a synchronous, readonly singleton loan.
        // The only observation is the initialized Copy i64. No identity,
        // mutation, nested call, suspension, escape or ownership transfer.
        PointerNeed("fnc"); var name = PointerName();
        PointerNeed("("); PointerNeed("Pointer"); PointerNeed("<");
        PointerNeed("int"); PointerNeed(">");
        var parameter = PointerName();
        if (name == parameter) throw new CompilerError("E_POINTER_ALIAS", "helper name shadows parameter");
        PointerNeed(")"); PointerNeed(":"); PointerNeed("int"); PointerNeed("{");
        PointerNeed("return"); PointerNeed(parameter); PointerNeed(".");
        PointerNeed("read"); PointerNeed("("); PointerNeed(")");
        PointerNeed(";"); PointerNeed("}");
        // Specialize the verified readonly borrow to a Copy scalar CIL argument.
        // This retains a real function call with no guest pointer wrapper.
        return new Function(name, ["$borrowed_value"], CheckedType.Int,
            [new ReturnStmt(new Arg("$borrowed_value"))]);
    }

    private Function ParseMutablePointerHelper()
    {
        PointerNeed("fnc"); var name = PointerName();
        PointerNeed("("); PointerNeed("mut"); PointerNeed("Pointer");
        PointerNeed("<"); PointerNeed("int"); PointerNeed(">");
        var parameter = PointerName();
        if (name == parameter) throw new CompilerError("E_POINTER_ALIAS", "helper name shadows parameter");
        string? scalar = null;
        if (Eat(","))
        {
            PointerNeed("int"); scalar = PointerName();
            if (scalar == parameter || scalar == name)
                throw new CompilerError("E_POINTER_ALIAS", "duplicate mutable helper formal");
        }
        PointerNeed(")"); PointerNeed(":"); PointerNeed("void"); PointerNeed("{");
        PointerNeed(parameter); PointerNeed("."); PointerNeed("write"); PointerNeed("(");
        if (scalar != null)
        {
            PointerNeed(scalar); PointerNeed(")"); PointerNeed(";"); PointerNeed("}");
            return new Function(name, ["$exclusive_slot", "$scalar_value"], CheckedType.Void, [], 0, true);
        }
        bool negative = Eat("-");
        var raw = Peek;
        if (!long.TryParse((negative ? "-" : "") + raw, NumberStyles.AllowLeadingSign,
                CultureInfo.InvariantCulture, out var value))
            throw new CompilerError("E_POINTER_OVERFLOW", "mutable helper requires signed i64 literal");
        _position++;
        PointerNeed(")"); PointerNeed(";"); PointerNeed("}");
        return new Function(name, ["$exclusive_slot"], CheckedType.Void, [], value);
    }

    private List<Function> ParseOwnedScalarPointer(Function? helper = null, Function? mutableHelper = null)
    {
        foreach (var token in new[] { "pub", "fnc", "main", "(", ")", ":", "int", "{",
                "let", "mut", "Pointer", "<", "int", ">" }) PointerNeed(token);
        var owner = PointerName();
        if (helper?.Name == owner || mutableHelper?.Name == owner) throw new CompilerError("E_POINTER_ALIAS", "owner shadows borrowed helper");
        PointerNeed("="); PointerNeed("Pointer"); PointerNeed(".");
        var initialized = Eat("alloc_value");
        if (!initialized) PointerNeed("alloc");
        PointerNeed("<"); PointerNeed("int"); PointerNeed(">"); PointerNeed("(");
        List<Statement> body = [];
        var scalars = new Dictionary<string, (Expression Expr, long Known)>(StringComparer.Ordinal);
        var cells = new (Expression Expr, long Known)?[16];
        bool live = false;
        int count = 1;
        bool scalarCallArgument = false;

        (Expression Expr, long Known) Bind((Expression Expr, long Known) value)
        {
            int slots = body.Count(s => s is LocalBinding);
            if (slots >= 4)
                throw new CompilerError("E_POINTER_LIMIT", "four scalar storage bindings per direct CIL region");
            var name = "$ptr" + slots.ToString(CultureInfo.InvariantCulture);
            body.Add(new LocalBinding(name, value.Expr));
            return (new Arg(name), value.Known);
        }
        int Index(int low, int high)
        {
            if (!int.TryParse(Peek, NumberStyles.None, CultureInfo.InvariantCulture, out var n)
                || n < low || n > high)
                throw new CompilerError("E_POINTER_BOUNDS", "index or capacity outside static region");
            _position++;
            return n;
        }
        void RequireLive()
        {
            if (!live) throw new CompilerError("E_POINTER_LIFETIME", "owner unavailable or already closed");
        }
        (Expression Expr, long Known) Value(int min = 0, int depth = 0)
        {
            if (depth > 16) throw new CompilerError("E_POINTER_LIMIT", "pointer expression nesting");
            (Expression Expr, long Known) left;
            if (Eat("("))
            {
                left = Value(0, depth + 1); PointerNeed(")");
            }
            else if (Eat("-"))
            {
                if (Eat("9223372036854775808")) left = (new Literal(long.MinValue), long.MinValue);
                else
                {
                    var rhs = Value(30, depth + 1);
                    left = (new Binary("-", new Literal(0), rhs.Expr), checked(-rhs.Known));
                }
            }
            else if (long.TryParse(Peek, NumberStyles.None, CultureInfo.InvariantCulture, out var number))
            {
                _position++; left = (new Literal(number), number);
            }
            else if (Eat(owner))
            {
                if (scalarCallArgument) throw new CompilerError("E_POINTER_AUTHORITY", "conflicting access during mutable loan");
                RequireLive(); PointerNeed(".");
                if (Peek is "len" or "size_bytes")
                {
                    var bytes = Eat("size_bytes");
                    if (!bytes) PointerNeed("len");
                    PointerNeed("("); PointerNeed(")");
                    long n = bytes ? count * 8L : count;
                    left = (new Literal(n), n);
                }
                else
                {
                    bool singleton = Eat("read");
                    if (!singleton) PointerNeed("read_at");
                    PointerNeed("(");
                    if (singleton && count != 1)
                        throw new CompilerError("E_POINTER_BOUNDS", "read requires a singleton");
                    var index = singleton ? 0 : Index(0, count - 1);
                    PointerNeed(")");
                    left = cells[index] ?? throw new CompilerError("E_POINTER_INITIALIZE", "uninitialized element");
                }
            }
            else
            {
                var name = PointerName();
                if (helper != null && helper.MutableWrite == null && name == helper.Name)
                {
                    if (scalarCallArgument) throw new CompilerError("E_POINTER_AUTHORITY", "conflicting access during mutable loan");
                    RequireLive();
                    PointerNeed("(");
                    if (Peek == "borrow")
                    {
                        var offset = _offsets[_position];
                        PointerNeed("borrow");
                        if (Peek != "!" || _offsets[_position] != offset + "borrow".Length)
                            throw new CompilerError("E_POINTER_SYNTAX", "borrow! must be contiguous");
                        PointerNeed("!");
                    }
                    PointerNeed(owner, "E_POINTER_AUTHORITY");
                    PointerNeed(")");
                    if (count != 1)
                        throw new CompilerError("E_POINTER_BOUNDS", "readonly helper requires singleton");
                    var cell = cells[0] ?? throw new CompilerError("E_POINTER_INITIALIZE", "borrowed element uninitialized");
                    left = (new Call(helper.Name, [cell.Expr]), cell.Known);
                }
                else if (!scalars.TryGetValue(name, out left))
                    throw new CompilerError("E_POINTER_ESCAPE", "unknown scalar or unsupported pointer expression");
            }
            while (true)
            {
                var op = Peek;
                int precedence = op == "*" ? 20 : op is "+" or "-" ? 10 : -1;
                if (precedence < min) return left;
                _position++;
                var right = Value(precedence + 1, depth + 1);
                long known = op switch
                {
                    "+" => checked(left.Known + right.Known),
                    "-" => checked(left.Known - right.Known),
                    "*" => checked(left.Known * right.Known),
                    _ => throw new CompilerError("E_POINTER_PROFILE", "unsupported operation")
                };
                left = (new Binary(op, left.Expr, right.Expr), known);
            }
        }
        try
        {
            if (initialized) cells[0] = Bind(Value());
            else count = Index(1, 16);
            PointerNeed(")"); PointerNeed(";"); live = true;
            int steps = 0;
            while (Peek != "return")
            {
                if (++steps > 32) throw new CompilerError("E_POINTER_LIMIT", "operation budget exceeded");
                if (Eat("val"))
                {
                    PointerNeed("int"); var name = PointerName();
                    if (name == owner || name == helper?.Name || name == mutableHelper?.Name || scalars.ContainsKey(name))
                        throw new CompilerError("E_POINTER_ALIAS", "duplicate pointer or scalar name");
                    PointerNeed("="); scalars.Add(name, Bind(Value())); PointerNeed(";");
                }
                else if (mutableHelper?.MutableWrite is long write && Eat(mutableHelper.Name))
                {
                    RequireLive(); PointerNeed("(");
                    if (Peek == "borrow")
                    {
                        var offset = _offsets[_position];
                        PointerNeed("borrow");
                        if (Peek != "!" || _offsets[_position] != offset + "borrow".Length)
                            throw new CompilerError("E_POINTER_SYNTAX", "borrow! must be contiguous");
                        PointerNeed("!");
                    }
                    PointerNeed("mut", "E_POINTER_AUTHORITY");
                    PointerNeed(owner, "E_POINTER_AUTHORITY");
                    Expression? scalar = null;
                    if (mutableHelper.MutableScalar)
                    {
                        PointerNeed(",");
                        scalarCallArgument = true;
                        var arg = Value();
                        scalarCallArgument = false;
                        scalar = arg.Expr; write = arg.Known;
                    }
                    PointerNeed(")"); PointerNeed(";");
                    if (count != 1) throw new CompilerError("E_POINTER_BOUNDS", "mutable helper requires singleton");
                    // The old immutable snapshots remain intact. A fresh scalar
                    // local has exclusive address authority only during this call.
                    var cell = Bind((new Literal(0), 0));
                    var storage = ((Arg)cell.Expr).Name;
                    body.Add(new MutablePointerCall(mutableHelper.Name, storage, scalar));
                    cells[0] = (cell.Expr, write);
                }
                else
                {
                    RequireLive(); PointerNeed(owner); PointerNeed(".");
                    if (Eat("close"))
                    {
                        PointerNeed("("); PointerNeed(")"); PointerNeed(";"); live = false;
                    }
                    else if (Eat("fill"))
                    {
                        PointerNeed("(");
                        // Evaluate once before updating any cell, including a source cell.
                        var value = Bind(Value());
                        PointerNeed(")"); PointerNeed(";");
                        for (int i = 0; i < count; i++) cells[i] = value;
                    }
                    else if (Eat("swap_at"))
                    {
                        PointerNeed("("); var i = Index(0, count - 1);
                        PointerNeed(","); var j = Index(0, count - 1);
                        PointerNeed(")"); PointerNeed(";");
                        var first = cells[i] ?? throw new CompilerError("E_POINTER_INITIALIZE", "swap requires initialized elements");
                        var second = cells[j] ?? throw new CompilerError("E_POINTER_INITIALIZE", "swap requires initialized elements");
                        // Stored immutable CIL locals retain the original values.
                        // Rebinding the compiler's cell map needs no extra guest allocation.
                        cells[i] = second; cells[j] = first;
                    }
                    else
                    {
                        bool singleton = Eat("write");
                        if (!singleton) PointerNeed("write_at");
                        PointerNeed("(");
                        if (singleton && count != 1)
                            throw new CompilerError("E_POINTER_BOUNDS", "write requires a singleton");
                        var index = singleton ? 0 : Index(0, count - 1);
                        if (!singleton) PointerNeed(",");
                        cells[index] = Bind(Value()); PointerNeed(")"); PointerNeed(";");
                    }
                }
            }
            PointerNeed("return");
            if (live) throw new CompilerError("E_POINTER_LIFETIME", "owner must close before return");
            body.Add(new ReturnStmt(Value().Expr));
            PointerNeed(";"); PointerNeed("}");
            if (Peek != "<eof>") throw new CompilerError("E_POINTER_ESCAPE", "extra declarations not admitted");
            var main = new Function("main", [], CheckedType.Int, body);
            List<Function> functions = [];
            if (helper != null) functions.Add(helper);
            if (mutableHelper != null) functions.Add(mutableHelper);
            functions.Add(main);
            return functions;
        }
        catch (OverflowException)
        {
            throw new CompilerError("E_POINTER_OVERFLOW", "checked signed i64 arithmetic overflow");
        }
    }


    private List<Function> ParsePointPlacement()
    {
        void Need(string s) { if (!Eat(s)) throw PointPlacement.Invalid(); }
        void Op(string s)
        {
            int offset = _offsets[_position];
            Need(s);
            if (Peek != "!" || _offsets[_position] != offset + s.Length) throw PointPlacement.Invalid();
            int bang = _offsets[_position];
            Need("!");
            if (_position >= _offsets.Count || _offsets[_position] <= bang + 1)
                throw PointPlacement.Invalid();
        }
        string Id()
        {
            string n;
            try { n=PointerName(); } catch (CompilerError) { throw PointPlacement.Invalid(); }
            if (n.Length>64 || n[0] is < 'a' or > 'z' ||
                n is "s" or "p" or "x" or "y" or "new" or "at" or "to" or "empty" or "alloc" or "destroy" or "free"
                or "struct" or "class" or "constructor" or "self" or "with" or "mut" or "null" or "if" or "else" or "end"
                or "for" or "while" or "defer" or "recover" or "freeze" or "weak" or "move" or "export" or "from")
                throw PointPlacement.Invalid();
            return n;
        }
        long Number()
        {
            if (!long.TryParse(Peek, NumberStyles.None, CultureInfo.InvariantCulture, out long n)) throw PointPlacement.Invalid();
            _position++; return n;
        }
        foreach (var s in new[]{"define","struct","Point","{","int","x",";","int","y",";","}","with","{","constructor","(","int","x",",","int","y",")","{","self",".","x","=","x",";","self",".","y","=","y",";","}","}","pub","fnc","main","(",")",":","int","{","let","Storage","<","Point",">","s","="}) Need(s);
        Op("alloc"); Need("Point"); Need(";");
        foreach (var s in new[]{"let","mut","RawPointer","<","Point",">","p","=","RawPointer",".","empty","<","Point",">","(",")",";"}) Need(s);
        List<PointStep> steps = [];
        Dictionary<string,int> copies = new(StringComparer.Ordinal);
        while (Peek != "return")
        {
            if (steps.Count >= 32) throw PointPlacement.Invalid();
            PointStep step;
            if (Eat("new"))
            {
                Need("Point"); Need("("); long x=Number(); Need(","); long y=Number(); Need(")"); Need("at"); Need("s");
                step=new(PointOp.Construct,x,y);
            }
            else if (Peek=="ref") { Op("ref"); Need("p"); Need("to"); Need("s"); step=new(PointOp.Bind); }
            else if (Eat("val"))
            {
                var n=Id(); if (!copies.TryAdd(n,copies.Count)) throw PointPlacement.Invalid();
                Need("="); Need("("); Op("deref"); Need("p"); Need(")"); Need(".");
                int field=0; if (!Eat("x")) { Need("y"); field=1; }
                step=new(PointOp.CopyField,Field:field);
            }
            else if (Peek=="unref") { Op("unref"); Need("p"); step=new(PointOp.Detach); }
            else if (Peek=="destroy") { Op("destroy"); Need("s"); step=new(PointOp.Destroy); }
            else if (Peek=="free") { Op("free"); Need("s"); step=new(PointOp.Free); }
            else throw PointPlacement.Invalid();
            Need(";"); steps.Add(step);
        }
        Need("return");
        List<int> result=[];
        do {
            if (result.Count>=2 || !copies.TryGetValue(Id(),out var i)) throw PointPlacement.Invalid();
            result.Add(i);
        } while (Eat("+"));
        Need(";"); Need("}"); if (Peek!="<eof>") throw PointPlacement.Invalid();
        var plan=new PointPlacement(steps,result); plan.Verify();
        return [new Function("main",[],CheckedType.Int,[],Placement:plan)];
    }

    private List<Function> ParseReusableSlot()
    {
        static CompilerError Invalid() => new("E_POINTER_SLOT_PROFILE", "invalid reusable local scalar slot");
        string Id()
        {
            string n;
            try { n = PointerName(); }
            catch (CompilerError) { throw Invalid(); }
            if (n is "mut" or "null" or "to" or "empty" or "if" or "else" or "end" or
                "while" or "for" or "class" or "struct" or "new" or "defer" or "recover" or
                "freeze" or "weak" or "move" or "const" or "set" or "do" or "fi" or
                "match" or "on" or "default" or "with" or "using" or "constructor" or "destructor")
                throw Invalid();
            return n;
        }
        void Need(string token)
        {
            if (!Eat(token)) throw Invalid();
        }
        void Op(string op)
        {
            if (Peek != op) throw Invalid();
            int offset = _offsets[_position];
            Need(op);
            if (Peek != "!" || _offsets[_position] != offset + op.Length) throw Invalid();
            int afterBang = _offsets[_position] + 1;
            if (afterBang >= _source.Length || _source[afterBang] is not (' ' or '\t' or '\r' or '\n'))
                throw Invalid();
            Need("!");
        }
        long Number()
        {
            if (!long.TryParse(Peek, NumberStyles.None, CultureInfo.InvariantCulture, out long n))
                throw Invalid();
            _position++;
            return n;
        }
        foreach (var t in new[] { "pub", "fnc", "main", "(", ")", ":", "int", "{", "let" })
            Need(t);
        var owners = new Dictionary<string, long>(StringComparer.Ordinal);
        var values = new Dictionary<string, long>(StringComparer.Ordinal);
        while (!Eat("mut"))
        {
            if (owners.Count >= 16) throw Invalid();
            string owner = Id();
            Need(":"); Need("int"); Need("=");
            long value = Number();
            Need(";");
            if (!owners.TryAdd(owner, value) || !values.TryAdd(owner, value)) throw Invalid();
            Need("let");
        }
        Need("RawPointer"); Need("<"); Need("int"); Need(">");
        string slot = Id();
        if (values.ContainsKey(slot)) throw Invalid();
        foreach (var t in new[] { "=", "RawPointer", ".", "empty", "<", "int", ">", "(", ")", ";" })
            Need(t);
        string? bound = null;
        int operations = 0;
        while (Peek != "return")
        {
            if (++operations > 32) throw Invalid();
            if (Peek == "ref")
            {
                Op("ref"); Need(slot); Need("to");
                string owner = Id();
                if (bound is not null || !owners.ContainsKey(owner)) throw Invalid();
                bound = owner;
            }
            else if (Eat("val"))
            {
                string copy = Id();
                Need("="); Op("deref"); Need(slot);
                if (bound is null || copy == slot || !values.TryAdd(copy, owners[bound]))
                    throw Invalid();
            }
            else if (Peek == "unref")
            {
                Op("unref"); Need(slot);
                if (bound is null) throw Invalid();
                bound = null;
            }
            else throw Invalid();
            Need(";");
        }
        if (bound is not null) throw Invalid();
        Need("return");
        long Term()
        {
            if (Peek.Length > 0 && char.IsAsciiDigit(Peek[0])) return Number();
            if (!values.TryGetValue(Id(), out long v)) throw Invalid();
            return v;
        }
        long answer = Term();
        int terms = 1;
        try
        {
            while (Peek is "+" or "-")
            {
                if (++terms > 32) throw Invalid();
                bool add = Eat("+");
                if (!add) Need("-");
                long rhs = Term();
                answer = add ? checked(answer + rhs) : checked(answer - rhs);
            }
        }
        catch (OverflowException) { throw Invalid(); }
        Need(";"); Need("}");
        if (Peek != "<eof>") throw Invalid();
        // All referents are immutable literal i64 places, all copied values
        // and transitions were authenticated. No source address survives;
        // normal direct CIL emission can promote this closed scalar result.
        return [new Function("main", [], CheckedType.Int, [new ReturnStmt(new Literal(answer))])];
    }

    private List<Function> ParseBorrowedLocalPointer()
    {
        // Intentionally closed-world: no branches, loops, calls, await,
        // actor boundaries, FFI, unsafe blocks, pointer copying or alias
        // mutation. One lexical handle is released before the only return.
        PointerNeed("pub");
        PointerNeed("fnc");
        PointerNeed("main");
        PointerNeed("(");
        PointerNeed(")");
        PointerNeed(":");
        PointerNeed("int", "E_POINTER_TYPE");
        PointerNeed("{");
        PointerNeed("let");
        var referent = PointerName();
        PointerNeed(":");
        PointerNeed("int", "E_POINTER_TYPE");
        PointerNeed("=");
        if (!long.TryParse(Peek, NumberStyles.None,
                CultureInfo.InvariantCulture, out var value))
            throw new CompilerError("E_POINTER_INITIALIZE",
                "local pointer source requires an initialized signed int64 literal");
        _position++;
        PointerNeed(";");

        PointerNeed("val");
        PointerNeed("Pointer", "E_POINTER_TYPE");
        PointerNeed("<", "E_POINTER_TYPE");
        PointerNeed("int", "E_POINTER_TYPE");
        PointerNeed(">", "E_POINTER_TYPE");
        var handle = PointerName();
        PointerNeed("=");
        PointerOperation("ref");
        PointerNeed(referent, "E_POINTER_PLACE");
        PointerNeed(";");

        PointerNeed("val");
        var copy = PointerName();
        PointerNeed("=");
        PointerOperation("deref");
        PointerNeed(handle, "E_POINTER_AUTHORITY");
        PointerNeed(";");

        PointerOperation("unref");
        PointerNeed(handle, "E_POINTER_AUTHORITY");
        PointerNeed(";");
        PointerNeed("return", "E_POINTER_LIFETIME");
        PointerNeed(copy, "E_POINTER_ESCAPE");
        PointerNeed(";");
        PointerNeed("}");
        if (Peek != "<eof>")
            throw new CompilerError("E_POINTER_ESCAPE",
                "local Pointer<int> handles may not escape into other declarations");

        var checkedPlan = new BorrowedLocalIntPlan(referent, handle, copy, value);
        return [checkedPlan.ToVerifiedScalarFunction()];
    }

    private List<Expression> Arguments(int depth)
    {
        Require("(");
        return ArgumentsAfterOpen(depth);
    }

    private bool StartsBareSequence() => (Peek is "seq" or "seq!") && _tokens[_position + 1] != "(";

    private bool EatReturnMarker()
    {
        if (Eat("return"))
        {
            if (Peek == "^")
            {
                RedundantReturnOffsets.Add(_offsets[_position]);
                _position++;
            }
        }
        else if (!Eat("^")) return false;
        if (Peek is "^" or "return")
            throw new CompilerError("E_RETURN_MARKER_ORDER", "only one redundant caret after return is permitted");
        return true;
    }

    // A bare sequence consumes the remaining comma list as one final argument.
    // Grouped seq remains an ordinary expression at any argument position.
    private List<Expression> ArgumentsAfterOpen(int depth)
    {
        List<Expression> args = [];
        var labels = new HashSet<string>(StringComparer.Ordinal);
        bool named = false;
        if (Peek != ")") do
        {
            if (args.Count >= 8) throw new CompilerError("E_LIMIT", "8 call arguments");
            string? label = null;
            if (_position + 1 < _tokens.Count && Peek.Length > 0 &&
                (Peek[0] is >= 'a' and <= 'z' or '_') &&
                (_tokens[_position + 1] is ":" or "="))
            {
                label = Name();
                bool colon = Eat(":");
                if (!colon) Require("=");
                if (colon && Peek == "=")
                    throw new CompilerError("E_PAIR_UNSUPPORTED", "Pair is not a named argument");
                if (!labels.Add(label))
                    throw new CompilerError("E_NAMED_DUP", label);
                named = true;
            }
            else if (named)
                throw new CompilerError("E_NAMED_ORDER", "positional argument after named argument");
            if (StartsBareSequence())
            {
                _position++;
                var sequence = ParseSequenceItems(depth + 1);
                args.Add(label is null ? sequence : new NamedActual(label, sequence));
                return args; // ParseSequenceItems consumed the call's close.
            }
            var value = ParseExpr(0, depth + 1);
            args.Add(label is null ? value : new NamedActual(label, value));
        } while (Eat(","));
        Require(")");
        return args;
    }

    // Return-position bare seq owns commas until the semicolon.
    // Only immediate fixed scalar factories are admitted here; no heap Product
    // or implicit Pair extraction. Preserve actual source order for BindCall.
    private Call ParseStaticApply(string name, int depth)
    {
        if (!_originalTokenStream)
            throw new CompilerError("E_APPLY_PROFILE", "Product factory requires original source tokens");
        bool record = Eat("Record");
        if (!record && !Eat("Tuple"))
            throw new CompilerError("E_APPLY_PROFILE", "expected one fixed Tuple.of or Record.of");
        Require("."); Require("of"); Require("(");
        List<Expression> values = [];
        var names = new HashSet<string>(StringComparer.Ordinal);
        if (!Eat(")"))
        {
            while (true)
            {
                if (values.Count >= 8) throw new CompilerError("E_LIMIT", "8 apply slots");
                string? label = null;
                if (record)
                {
                    label = Name();
                    if (!names.Add(label)) throw new CompilerError("E_NAMED_DUP", label);
                    int colon = _position;
                    Require(":");
                    if (Peek != "=" || _offsets[_position] != _offsets[colon] + 1)
                        throw new CompilerError("E_PAIR_UNSUPPORTED", "Record.of requires contiguous := fields");
                    Require("=");
                }
                var value = ParseExpr(0, depth + 1);
                values.Add(label is null ? value : new NamedActual(label, value));
                if (Eat(")")) break;
                Require(",");
                if (Eat(")")) break;
            }
        }
        Require(")");
        return new Call(name, values, Intrinsic: true, RecordApply: record);
    }
    private Expression ParseReturnExpr()
    {
        if (StartsBareSequence())
        {
            _position++;
            return ParseSequenceItems(0, bareReturn: true);
        }
        return ParseExpr(0, 0);
    }

    private Expression ParseSequenceItems(int depth, bool bareReturn = false)
    {
        if (Peek == ")" || (bareReturn && Peek == ";")) throw new CompilerError("E_SEQ_EMPTY", "sequence requires an expression");
        List<Expression> items = [];
        while (true)
        {
            if (items.Count >= 16) throw new CompilerError("E_LIMIT", "16 sequence item limit");
            if (Peek is "," or ")" or ";" or "<eof>")
                throw new CompilerError("E_SEQ_COMMA", "missing sequence expression");
            items.Add(ParseExpr(0, depth + 1));
            if (!Eat(",")) break;
        }
        if (!bareReturn) Require(")");
        else if (Peek != ";") throw new CompilerError("E_PARSE", "bare seq must end at return semicolon");
        return new Sequence(items);
    }

    private static bool ClosedLoopValue(Expression e, int depth = 0) =>
        depth <= 32 && (e switch
        {
            Literal => true,
            Binary b when b.Op is "+" or "-" or "*" or "/" or Binary.DivTrunc =>
                ClosedLoopValue(b.Left, depth + 1) && ClosedLoopValue(b.Right, depth + 1),
            _ => false
        });

    // First stateful value-loop slice: closed i64 state and checked scalar
    // operands only. The type checker separately validates lexical scope,
    // guard/result types, and replacement arity before CIL emission.
    private Expression ParseRecurLoop(int depth)
    {
        Require("loop"); Require("(");
        List<RecurState> states = [];
        HashSet<string> names = new(StringComparer.Ordinal);
        do
        {
            if (states.Count >= 8) throw new CompilerError("E_LIMIT", "8 recur state bindings");
            Require("val");
            var name = Name();
            if (name is "loop" or "recur" or "break" or "if" or "else" or "fi" || !names.Add(name))
                throw new CompilerError("E_RECUR_BINDING", "duplicate or reserved loop state");
            if (Eat(":")) Require("int");
            Require("=");
            states.Add(new RecurState(name, ParseExpr(0, depth + 1)));
        } while (Eat(","));
        Require(")"); Require("{");
        List<RecurExit> exits = [];
        bool terminalElse = false;
        while (Eat("if"))
        {
            if (exits.Count >= 32) throw new CompilerError("E_LIMIT", "32 recur exit guards");
            var predicate = ParseExpr(0, depth + 1);
            Require("{"); Require("break");
            var result = ParseExpr(0, depth + 1);
            Require(";"); Require("}");
            exits.Add(new RecurExit(predicate, result));
            if (Eat("else")) { Require("{"); terminalElse = true; break; }
        }
        if (exits.Count == 0) throw new CompilerError("E_RECUR_TAIL", "state loop requires valued exit");
        Require("recur"); Require("(");
        List<Expression> updates = [];
        do
        {
            if (updates.Count >= 8) throw new CompilerError("E_RECUR_ARITY", "too many recur operands");
            updates.Add(ParseExpr(0, depth + 1));
        } while (Eat(","));
        Require(")"); Require(";");
        if (terminalElse) { Require("}"); Eat("fi"); }
        Require("}");
        if (updates.Count != states.Count) throw new CompilerError("E_RECUR_ARITY", "state replacement arity");
        if (Peek == "(") throw new CompilerError("E_VALUE_LOOP_PROFILE", "computed value is not callable");
        return new RecurLoop(states, exits, updates);
    }

    // Inline task is a lexical scope, not a child task or OS-thread join.
    // This bootstrap intentionally supports only scalar int/void, pure
    // expressions and nested inline blocks. Unknown statements/effects fail
    // before CIL emission. A body return exits this scope, not its caller.
    private InlineTask ParseInlineTask(int depth, bool requireVoid = false)
    {
        if (depth > 32) throw new CompilerError("E_LIMIT", "inline task nesting limit");
        Require("sync"); Require("task");
        string? payload = null;
        if (Eat("<"))
        {
            if (Peek is not ("int" or "void"))
                throw new CompilerError("E_TASK_UNSUPPORTED", "inline task payload type not lowered");
            payload = Peek;
            _position++;
            Require(">");
        }
        // 'do sync task' is strictly a void statement, even without <void>.
        // A result-producing inline task must be used as 'sync task<int>'
        // rather than silently discarding its payload through 'do'.
        if (requireVoid && payload is not null and not "void")
            throw new CompilerError("E_TASK_RETURN_TYPE",
                "do sync task only accepts a void payload");
        Require("{");
        List<InlineTask> prelude = [];
        while (Peek == "do")
        {
            Eat("do");
            if (Peek != "sync")
                throw new CompilerError("E_TASK_UNSUPPORTED", "do task requires TaskScope");
            prelude.Add(ParseInlineTask(depth + 1, requireVoid: true));
            Eat(";");
        }
        if (Peek == "sync")
            throw new CompilerError("E_SYNTAX",
                "standalone sync task statement requires do");
        Expression? result = null;
        if (Eat("return"))
        {
            if (!Eat(";"))
            {
                result = ParseExpr(0, depth + 1);
                Require(";");
            }
        }
        if (Peek is "await" or "task" or "susp" or "using" or "defer")
            throw new CompilerError("E_TASK_UNSUPPORTED",
                "suspension, spawned tasks and scoped cleanup need verified lowering");
        Require("}");
        if ((payload == "int" && result is null) ||
            (payload == "void" && result is not null) ||
            (requireVoid && result is not null))
            throw new CompilerError("E_TASK_RETURN_TYPE",
                "inline task body return disagrees with required void payload");
        return new InlineTask(prelude, result);
    }

    private Expression ParseExpr(int min, int depth, string pipeDirection = "")
    {
        if (depth > 32) throw new CompilerError("E_LIMIT", "expression nesting limit");
        Expression left;
        if (Peek == "sync") left = ParseInlineTask(depth + 1);
        else if (Peek is "await" or "task") throw new CompilerError("E_TASK_UNSUPPORTED", "spawn and await require verified TaskScope");
        else if (Peek == "loop" && _position + 1 < _tokens.Count && _tokens[_position + 1] == "(")
            left = ParseRecurLoop(depth);
        else if (Peek == "loop" && _position + 1 < _tokens.Count && _tokens[_position + 1] == "{")
        {
            Require("loop"); Require("{"); Require("break");
            if (Peek is ";" or "}") throw new CompilerError("E_BREAK_VALUE", "value loop requires an operand");
            left = ParseExpr(0, depth + 1);
            // Single-exit closed arithmetic only; the usual type checker
            // and checked CIL emission remain authoritative.
            if (!ClosedLoopValue(left))
                throw new CompilerError("E_VALUE_LOOP_PROFILE", "value loop requires closed scalar arithmetic");
            Require(";"); Require("}");
            if (Peek == "(") throw new CompilerError("E_VALUE_LOOP_PROFILE", "computed value is not callable");
        }
        else if (Eat("seq!")) { Require("("); left = ParseSequenceItems(depth); }
        else if (Eat("("))
        {
            if (Eat(">")) left = ParseSequenceItems(depth);
            else { left = ParseExpr(0, depth + 1); Require(")"); }
        }
        else if (Eat("-"))
        {
            // Exactly 2^63 is permitted only as a *negative* signed-i64
            // literal. Never parse it as an overflowing positive Int64.
            if (Peek == "9223372036854775808")
            {
                _position++;
                left = new Literal(long.MinValue);
            }
            else left = new Binary("-", new Literal(0), ParseExpr(30, depth + 1));
        }
        else if (Eat("match")) left = ParseValueMatch(depth + 1);
        else if (Peek.Length > 0 && Peek[0] is >= '0' and <= '9')
        {
            var raw = Peek; _position++;
            if (!long.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var value))
                throw new CompilerError("E_LITERAL", "64-bit signed literal overflow");
            left = new Literal(value);
        }
        else if (Peek is "true" or "false")
            throw new CompilerError("E_TYPE", "boolean literal outside direct scalar CIL profile");
        else if (Eat("Integer"))
        {
            Require("."); Require(Binary.DivTrunc); Require("(");
            var dividend = ParseExpr(0, depth + 1); Require(",");
            left = new Binary(Binary.DivTrunc, dividend, ParseExpr(0, depth + 1)); Require(")");
        }
        else
        {
            var name = Name();
            if (Eat("("))
            {
                left = new Call(name, ArgumentsAfterOpen(depth));
            }
            else if (Eat("."))
            {
                if (!_originalTokenStream)
                    throw new CompilerError("E_APPLY_PROFILE", "static callable requires original source tokens");
                if (Eat("call"))
                {
                    Require("(");
                    left = new Call(name, ArgumentsAfterOpen(depth), Intrinsic: true);
                }
                else if (Eat("apply"))
                {
                    Require("(");
                    left = ParseStaticApply(name, depth);
                }
                else throw new CompilerError("E_APPLY_PROFILE", "unverified callable member");
            }
            else left = new Arg(name);
        }
        while (true)
        {
            int precedence = Peek is "*" or "/" ? 20 : Peek is "+" or "-" ? 10
                : Peek is ">" or ">=" or "eq" or "==" ? 5 : Peek is "|>" or "<|" ? 1 : -1;
            if (precedence < min) break;
            var op = Peek; _position++;
            if (op is "|>" or "<|")
            {
                if (pipeDirection.Length != 0 && pipeDirection != op)
                    throw new CompilerError("E_PARSE", "mixed pipeline directions require parentheses");
                pipeDirection = op;
                if (op == "|>")
                {
                    var target = Name();
                    List<Expression> args = Peek == "(" ? Arguments(depth + 1) : [];
                    if (args.Count >= 8) throw new CompilerError("E_LIMIT", "8 call arguments");
                    args.Insert(0, left);
                    left = new Call(target, args);
                }
                else
                {
                    string target;
                    List<Expression> args;
                    if (left is Arg a) { target = a.Name; args = []; }
                    else if (left is Call c && !c.Intrinsic) { target = c.Name; args = new List<Expression>(c.Args); }
                    else throw new CompilerError("E_PARSE", "reverse pipeline requires a named function");
                    if (args.Count >= 8) throw new CompilerError("E_LIMIT", "8 call arguments");
                    var rhs = ParseExpr(precedence, depth + 1, op);
                    args.Insert(0, rhs);
                    left = new Call(target, args);
                }
            }
            else
                left = new Binary(op, left, ParseExpr(precedence + 1, depth + 1));
        }
        return left;
    }

    private long ReadMatcherInteger()
    {
        bool negative=Eat("-");
        string raw=Peek;
        if (raw.Length==0 || raw.Any(c=>!char.IsAsciiDigit(c)))
            throw new CompilerError("E_PATTERN_TYPE","matcher requires signed i64 literal");
        _position++;
        if (!long.TryParse((negative?"-":"")+raw,NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out long n))
            throw new CompilerError("E_PATTERN_TYPE","matcher requires signed i64 literal");
        return n;
    }
    private long[] ReadMatcherDescriptor(string declaring)
    {
        if (Eat("on"))
        {
            if (_matcherConstants.TryGetValue(Peek,out var previous)) { _position++; return previous; }
            return [ReadMatcherInteger()];
        }
        Require("match"); Require("|");
        string parameter=Name();
        if (parameter=="_" || parameter==declaring || parameter is "match" or "on" or "over" or "end" or "when" or "eq")
            throw new CompilerError("E_PATTERN_NAME","reserved or shadowed matcher parameter");
        Require("|"); Require("->");
        var values=new List<long>();
        var unique=new HashSet<long>();
        do
        {
            if (values.Count>=64) throw new CompilerError("E_PATTERN_LIMIT","matcher alternatives exceed 64");
            if (!Eat(parameter)) throw new CompilerError("E_PATTERN_NAME","matcher must compare its own subject");
            if (!Eat("eq") && !Eat("==")) throw new CompilerError("E_PATTERN_TYPE","matcher requires exact integer equality");
            long v=ReadMatcherInteger();
            if (!unique.Add(v)) throw new CompilerError("E_PATTERN_DUPLICATE","duplicate integer alternative");
            values.Add(v);
        } while (Eat("||"));
        return values.ToArray();
    }
    private void ReadMatcherPrelude()
    {
        while (Eat("const"))
        {
            Require("Pattern");
            bool array=Eat("[");
            if (array) Require("]");
            string name=Name();
            if (name is "_" or "main" or "match" or "on" or "over" or "end" or "when" or "eq"
                || _matcherConstants.Count+_matcherArrays.Count>=128)
                throw new CompilerError("E_PATTERN_NAME","reserved or excessive Pattern name");
            Require("=");
            if (array)
            {
                Require("[");
                var elements=new List<long[]>();
                int alternatives=0;
                do
                {
                    if (elements.Count>=64) throw new CompilerError("E_PATTERN_LIMIT","Pattern array exceeds 64");
                    var element=ReadMatcherDescriptor(name);
                    alternatives+=element.Length;
                    if (alternatives>64) throw new CompilerError("E_PATTERN_LIMIT","expanded Pattern array exceeds 64");
                    elements.Add(element);
                } while (Eat(","));
                Require("]");
                _matcherArrays.Add(name,elements.ToArray());
            }
            else _matcherConstants.Add(name,ReadMatcherDescriptor(name));
            Require(";");
        }
    }

    private Expression ParseValueMatch(int depth)
    {
        if (depth > 16) throw new CompilerError("E_LIMIT", "match nesting limit");
        if (_matcherProfile && Eat("<")) { Require("int"); Require(">"); }
        var subject = ParseExpr(0, depth + 1);
        Require("over");
        List<ValueArm> arms = [];
        while (Peek != "end")
        {
            if (Peek == "<eof>") throw new CompilerError("E_PARSE", "expected end of match");
            if (arms.Count >= 128) throw new CompilerError("E_LIMIT", "match arm limit");
            if (!_matcherProfile || (!(_matcherConstants.ContainsKey(Peek) || _matcherArrays.ContainsKey(Peek) || Peek=="_"))) Require("on");
            // Scalar-only CIL matches must not silently treat the 'is' in
            // on is Ok<line> as a catch-all binding. Until Result/Option
            // lowering exists, reject the nominal variant profile explicitly.
            if (Peek == "is")
                throw new CompilerError("E_UNSUPPORTED_TYPE",
                    "on is Ok/Err/Some/None requires typed ADT CIL lowering");
            long? literal = null;
            string? binder = null;
            long[]? group = null;
            if (_matcherProfile && _matcherConstants.TryGetValue(Peek,out var stored))
            {
                _position++;
                group=stored;
            }
            else if (_matcherProfile && _matcherArrays.TryGetValue(Peek,out var array))
            {
                _position++;
                Require("[");
                long index=ReadMatcherInteger();
                Require("]");
                if (index<0 || index>=array.Length) throw new CompilerError("E_PATTERN_INDEX","index out of range");
                group=array[(int)index];
            }
            else if (Eat("_"))
            {
                // Wildcard: no binding.
            }
            else if (Peek.Length > 0 && Peek[0] is >= '0' and <= '9')
            {
                var raw = Peek;
                _position++;
                if (!long.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var n))
                    throw new CompilerError("E_LITERAL", "match pattern outside signed i64");
                literal = n;
            }
            else if (Eat("-"))
            {
                var raw = Peek;
                _position++;
                if (!long.TryParse("-" + raw, NumberStyles.AllowLeadingSign,
                    CultureInfo.InvariantCulture, out var n))
                    throw new CompilerError("E_LITERAL", "negative match pattern outside signed i64");
                literal = n;
            }
            else
            {
                binder = Name();
                if (binder is "on" or "when" or "over" or "end" or "match")
                    throw new CompilerError("E_PARSE", "invalid match binder");
            }
            Expression? guard = Eat("when") ? ParseExpr(0, depth + 1) : null;
            Require("->");
            Expression result;
            bool braced = Eat("{");
            if (braced)
            {
                // Scope is deliberately narrow: only an explicit return is
                // accepted; silently falling through is never a value arm.
                if (!EatReturnMarker())
                    throw new CompilerError("E_RETURN", "match block arm must explicitly return");
                if (StartsBareSequence())
                {
                    _position++;
                    result = ParseSequenceItems(depth + 1, bareReturn: true);
                }
                else result = ParseExpr(0, depth + 1);
                Require(";");
                Require("}");
                Eat(",");
            }
            else
            {
                result = ParseExpr(0, depth + 1);
                if (!Eat(",") && Peek != "end")
                    throw new CompilerError("E_PARSE", "expected comma after value arm");
            }
            if (group!=null)
            {
                if (arms.Count+group.Length>128) throw new CompilerError("E_PATTERN_LIMIT","expanded match arm limit");
                foreach(long value in group) arms.Add(new ValueArm(value,null,guard,result));
            }
            else arms.Add(new ValueArm(literal, binder, guard, result));
        }
        Require("end");
        if (arms.Count == 0) throw new CompilerError("E_MATCH", "empty match");
        return new ValueMatch(subject, arms);
    }
}

internal sealed class CIL(List<Function> functions, bool allowStdio)
{
    private readonly List<Function> _functions = functions;
    private readonly Dictionary<string, int> _symbols = new(StringComparer.Ordinal);
    private readonly HashSet<string> _reorderedOwners = new(StringComparer.Ordinal);
    private const int CallScratchBase = 37, CallScratchWidth = 8, CallScratchLevels = 8;

    private static (Expression[] Values, int[] Slots) BindCall(Call call, Function target)
    {
        if (target.Args.Count != call.Args.Count || call.Args.Count > CallScratchWidth)
            throw new CompilerError("E_ARITY", call.Name);
        var values = new Expression[call.Args.Count];
        var slots = new int[call.Args.Count];
        var occupied = new bool[call.Args.Count];
        bool named = false;
        int positional = 0;
        for (int i = 0; i < call.Args.Count; i++)
        {
            int slot;
            if (call.Args[i] is NamedActual n)
            {
                named = true;
                slot = target.Args.IndexOf(n.Name);
                if (slot < 0) throw new CompilerError("E_NAMED_UNKNOWN", n.Name);
                values[i] = n.Value;
            }
            else
            {
                if (named) throw new CompilerError("E_NAMED_ORDER", "positional argument after named argument");
                slot = positional++;
                values[i] = call.Args[i];
            }
            if (slot >= occupied.Length || occupied[slot])
                throw new CompilerError("E_NAMED_DUP", target.Args[slot]);
            occupied[slot] = true;
            slots[i] = slot;
        }
        if (occupied.Any(x => !x)) throw new CompilerError("E_ARITY", call.Name);
        return (values, slots);
    }

    private static bool Reordered(int[] slots)
    {
        for (int i = 0; i < slots.Length; i++) if (slots[i] != i) return true;
        return false;
    }

    internal void Check()
    {
        for (int i = 0; i < _functions.Count; i++)
            if (!_symbols.TryAdd(_functions[i].Name, i))
                throw new CompilerError("E_DUP_FUNCTION", _functions[i].Name);
        if (!_symbols.TryGetValue("main", out var index) ||
            _functions[index].Args.Count != 0 ||
            _functions[index].ReturnType != CheckedType.Int)
            throw new CompilerError("E_ENTRY", "requires main(): int with no args");
        bool namedStage=NamedStage.Verify(_functions);
        int[] state = new int[_functions.Count];
        bool[] outputEffects = new bool[_functions.Count];
        int inlineDepth = 0;
        for (int i = 0; i < state.Length; i++) WalkFunction(i);

        void WalkFunction(int id)
        {
            if (state[id] == 2) return;
            if (state[id] == 1) throw new CompilerError("E_CYCLE", _functions[id].Name);
            state[id] = 1;
            var function = _functions[id];
            if (function.Placement is PointPlacement placement)
            {
                if (_functions.Count != 1 || function.Name!="main" || function.Args.Count!=0 ||
                    function.Body.Count!=0 || function.ReturnType!=CheckedType.Int || function.MutableWrite!=null || function.MutableScalar || function.CompilerGenerated)
                    throw PointPlacement.Invalid();
                placement.Verify(); state[id]=2; return;
            }
            if (function.MutableWrite != null)
            {
                if (function.ReturnType != CheckedType.Void ||
                        function.Args.Count != (function.MutableScalar ? 2 : 1) ||
                        (function.MutableScalar && (function.Args[1] != "$scalar_value" || function.MutableWrite != 0)) ||
                        function.Args[0] != "$exclusive_slot" || function.Body.Count != 0 ||
                        function.Name == "main")
                    throw new CompilerError("E_POINTER_AUTHORITY", "invalid mutable helper signature");
                state[id] = 2;
                return;
            }
            if (function.ReturnType == CheckedType.Void && function.ParameterTypes is null)
                throw new CompilerError("E_POINTER_AUTHORITY", "unproven void helper");
            var scope = new HashSet<string>(StringComparer.Ordinal);
            var usedExclusiveSlots = new HashSet<string>(StringComparer.Ordinal);
            for (int statementIndex = 0; statementIndex < function.Body.Count; statementIndex++)
            {
                var statement = function.Body[statementIndex];
                switch (statement)
                {
                    case LocalBinding l:
                        if (WalkExpr(l.Initializer, _functions[id], scope, 0) != CheckedType.Int)
                            throw new CompilerError("E_TYPE", "local initializer must be int");
                        if (_functions[id].Args.Contains(l.Name) || !scope.Add(l.Name))
                            throw new CompilerError("E_DUP_LOCAL", l.Name);
                        break;
                    case MutablePointerCall m:
                        if (function.Name != "main" || !scope.Contains(m.Storage) ||
                                !m.Storage.StartsWith("$ptr", StringComparison.Ordinal) ||
                                !usedExclusiveSlots.Add(m.Storage) ||
                                !_symbols.TryGetValue(m.Helper, out var mutableId) ||
                                _functions[mutableId].MutableWrite == null)
                            throw new CompilerError("E_POINTER_AUTHORITY", "invalid exclusive call");
                        if (_functions[mutableId].MutableScalar != (m.Scalar != null))
                            throw new CompilerError("E_POINTER_AUTHORITY", "invalid mutable scalar argument arity");
                        // Only prior immutable scalar snapshots and checked arithmetic are admitted.
                        if (m.Scalar != null && (!PureScalar(m.Scalar, m.Storage, 0) ||
                                WalkExpr(m.Scalar, function, scope, 0) != CheckedType.Int))
                            throw new CompilerError("E_POINTER_AUTHORITY", "invalid exclusive scalar operand");
                        WalkFunction(mutableId);
                        break;
                    case PrintRecord record:
                        outputEffects[id] = true;
                        if (!allowStdio)
                            throw new CompilerError("E_PERMISSION", "stdio requires host --allow-stdio");
                        try
                        {
                            if (new UTF8Encoding(false, true).GetByteCount(record.Text) > 65536)
                                throw new CompilerError("E_STDIO_LIMIT", "65536 UTF-8 byte record limit");
                        }
                        catch (EncoderFallbackException)
                        { throw new CompilerError("E_STDIO_LITERAL", "invalid Unicode scalar text"); }
                        break;
                    case PrintTemplateRecord template:
                        outputEffects[id] = true;
                        if (!allowStdio)
                            throw new CompilerError("E_PERMISSION", "stdio requires host --allow-stdio");
                        if (template.Holes.Count is < 1 or > 8 || template.Segments.Count != template.Holes.Count + 1 ||
                            template.Segments.Sum(v => new UTF8Encoding(false, true).GetByteCount(v)) + 20 * template.Holes.Count > 256)
                            throw new CompilerError("E_PIPE_TEMPLATE_BUDGET", "dynamic template budget or shape");
                        foreach (Expression hole in template.Holes)
                        {
                            if (hole is not Arg && hole is not Binary("+" or "-", Arg, Literal { Number: >= 0 }))
                                throw new CompilerError("E_PIPE_TEMPLATE_PROFILE", "invalid checked arithmetic hole");
                            if (WalkExpr(hole, function, scope, 0) != CheckedType.Int)
                                throw new CompilerError("E_TYPE", "dynamic template requires bound i64");
                        }
                        break;
                    case InlineTaskStmt t:
                        WalkInline(t.Task, _functions[id], scope, 0, false);
                        break;
                    case PrintLine p:
                        outputEffects[id] = true;
                        if (!allowStdio)
                            throw new CompilerError("E_PERMISSION", "stdio requires host --allow-stdio");
                        if (WalkExpr(p.Value, _functions[id],
                            scope, 0) != CheckedType.Int)
                            throw new CompilerError("E_TYPE", "stdio.println expects int");
                        break;
                    case TypedIfStmt or CallStmt or VoidReturnStmt:
                        VerifyTypedBlock([statement], 0);
                        break;
                    case ConditionalReturnStmt conditional:
                        if (function.ParameterTypes is null ||
                            WalkExpr(conditional.Condition, function, scope, 0) != CheckedType.Bool ||
                            WalkExpr(conditional.Value, function, scope, 0) != function.ReturnType)
                            throw new CompilerError("E_TYPE", "conditional return requires bool condition and declared result type");
                        break;
                    case ReturnStmt r:
                    {
                        string? positive = scope.Count == 0
                            ? PositiveDivisorForReturn(function, statementIndex) : null;
                        // Only a float-returning helper's outer quotient selects
                        // binary64. A `/` anywhere else is refused.
                        if (function.ReturnType == CheckedType.Float)
                        {
                            if (function.Body.Count != 1)
                                throw new CompilerError("E_RETURN_TYPE", "float helper requires one return");
                            if (r.Value is Binary("/", var lhs, var rhs))
                            {
                                if (WalkExpr(lhs, function, scope, 1) != CheckedType.Int ||
                                    WalkExpr(rhs, function, scope, 1) != CheckedType.Int)
                                    throw new CompilerError("E_RETURN_TYPE", "float quotient requires integer operands");
                                break;
                            }
                            if (r.Value is not Call)
                                throw new CompilerError("E_RETURN_TYPE", "expected quotient or float call");
                        }
                        CheckedType resultType = WalkExpr(r.Value, function,
                            scope, 0, positive);
                        CheckedType declared = _functions[id].ReturnType;
                        if (resultType != declared)
                            throw new CompilerError("E_RETURN_TYPE",
                                "return expression does not match declared function type");
                        break;
                    }
                    default:
                        throw new CompilerError("E_PARSE", "unsupported function statement");
                }
            }
            state[id] = 2;

            void VerifyTypedBlock(List<Statement> body, int depth)
            {
                if (function.ParameterTypes is null || depth > 16)
                    throw new CompilerError("E_TYPE", "typed return block required");
                foreach (var statement in body)
                {
                    switch (statement)
                    {
                        case TypedIfStmt branch:
                            if (WalkExpr(branch.Condition, function, scope, 0) != CheckedType.Bool)
                                throw new CompilerError("E_TYPE", "conditional requires bool");
                            VerifyTypedBlock(branch.Yes, depth + 1);
                            if (branch.No != null) VerifyTypedBlock(branch.No, depth + 1);
                            break;
                        case ConditionalReturnStmt guard:
                            if (WalkExpr(guard.Condition, function, scope, 0) != CheckedType.Bool ||
                                WalkExpr(guard.Value, function, scope, 0) != function.ReturnType)
                                throw new CompilerError("E_TYPE", "conditional return type mismatch");
                            break;
                        case CallStmt call:
                            WalkExpr(call.Call, function, scope, 0);
                            break;
                        case VoidReturnStmt:
                            if (function.ReturnType != CheckedType.Void)
                                throw new CompilerError("E_RETURN_TYPE", "a value is required");
                            break;
                        case ReturnStmt ret:
                            if (WalkExpr(ret.Value, function, scope, 0) != function.ReturnType)
                                throw new CompilerError("E_RETURN_TYPE", "return type mismatch");
                            break;
                        default: throw new CompilerError("E_TYPE", "unsupported typed return block");
                    }
                }
            }
        }

        bool PureScalar(Expression e, string storage, int depth)
        {
            if (depth > 16) return false;
            return e switch
            {
                Literal => true,
                Arg a => a.Name != storage,
                Binary b when b.Op is "+" or "-" or "*" =>
                    PureScalar(b.Left, storage, depth + 1) && PureScalar(b.Right, storage, depth + 1),
                _ => false
            };
        }

        void WalkInline(InlineTask task, Function owner, HashSet<string> bound, int depth, bool valueRequired)
        {
            if (valueRequired && task.Result is null)
                throw new CompilerError("E_TASK_RETURN_TYPE", "void inline task used as an int");
            inlineDepth++;
            try
            {
                foreach (var child in task.Prelude) WalkInline(child, owner, bound, depth, false);
                if (task.Result is not null && WalkExpr(task.Result, owner, bound, depth) != CheckedType.Int)
                    throw new CompilerError("E_TASK_RETURN_TYPE", "inline task result must be int");
            }
            finally { inlineDepth--; }
        }

        CheckedType WalkExpr(Expression e, Function owner, HashSet<string> bound, int depth, string? positive = null)
        {
            if (depth > 16) throw new CompilerError("E_LIMIT", "match nesting limit");
            switch (e)
            {
                case Literal: return CheckedType.Int;
                case BoolLiteral when owner.ParameterTypes != null: return CheckedType.Bool;
                case ValueIf choice when owner.ParameterTypes != null:
                {
                    if (WalkExpr(choice.Condition, owner, bound, depth + 1) != CheckedType.Bool)
                        throw new CompilerError("E_TYPE", "conditional requires bool");
                    var yes = WalkExpr(choice.Yes, owner, bound, depth + 1);
                    var no = WalkExpr(choice.No, owner, bound, depth + 1);
                    if (yes == CheckedType.Void || yes != no)
                        throw new CompilerError("E_TYPE", "conditional arms require matching scalar types");
                    return yes;
                }
                case ArmLet local when owner.ParameterTypes != null:
                {
                    if (WalkExpr(local.Init, owner, bound, depth + 1) != CheckedType.Int)
                        throw new CompilerError("E_TYPE", "arm local requires int");
                    var inner = new HashSet<string>(bound, StringComparer.Ordinal);
                    if (owner.Args.Contains(local.Name) || !inner.Add(local.Name))
                        throw new CompilerError("E_DUP_LOCAL", local.Name);
                    return WalkExpr(local.Body, owner, inner, depth + 1);
                }
                case BooleanNot n when owner.ParameterTypes != null:
                    if (WalkExpr(n.Value, owner, bound, depth + 1) != CheckedType.Bool)
                        throw new CompilerError("E_TYPE", "boolean negation requires bool");
                    return CheckedType.Bool;
                case InlineTask t: WalkInline(t, owner, bound, depth, true); return CheckedType.Int;
                case Arg a:
                    int parameterIndex = owner.Args.IndexOf(a.Name);
                    if (bound.Contains(a.Name)) return CheckedType.Int;
                    if (parameterIndex < 0) throw new CompilerError("E_SYMBOL", a.Name, unresolvedValue: a.Name);
                    return owner.ParameterType(parameterIndex);
                case Binary b:
                {
                    int next = owner.ParameterTypes is null ? depth : depth + 1;
                    CheckedType lhs = WalkExpr(b.Left, owner, bound, next);
                    CheckedType rhs = WalkExpr(b.Right, owner, bound, next);
                    if (owner.ParameterTypes != null && b.Op is "&&" or "||")
                    {
                        if (lhs != CheckedType.Bool || rhs != CheckedType.Bool)
                            throw new CompilerError("E_TYPE", "logical operator requires bool operands");
                        return CheckedType.Bool;
                    }
                    if (owner.ParameterTypes != null && b.Op is "eq" or "==" or "neq" or "!=")
                    {
                        if (lhs != rhs || lhs == CheckedType.Void)
                            throw new CompilerError("E_TYPE", "equality requires matching scalar types");
                        return CheckedType.Bool;
                    }
                    if (lhs != CheckedType.Int || rhs != CheckedType.Int)
                        throw new CompilerError("E_TYPE",
                            "integer operator requires two signed int64 operands");
                    // Only a float helper's returned quotient has a binary64 result.
                    if (b.Op == "/")
                        throw new CompilerError("E_INT_DIVISION",
                            "'/' on two ints gives a double, which is supported only as the returned value of a float function; use Integer.div_trunc(a, b) for whole-number division");
                    if (b.Op == Binary.DivTrunc && !(positive != null && b.Right is Arg divisor &&
                        divisor.Name == positive && !bound.Contains(divisor.Name)))
                        CheckIntegerDivision(b);
                    return b.Op is ">" or ">=" or "<" or "<=" or "eq" or "==" or "neq" or "!=" ? CheckedType.Bool : CheckedType.Int;
                }
                case Call c:
                    if (c.Intrinsic && (owner.Args.Contains(c.Name) || bound.Contains(c.Name)))
                        throw new CompilerError("E_APPLY_PROFILE", "static callable receiver is shadowed");
                    if (!_symbols.TryGetValue(c.Name, out var target))
                        throw new CompilerError("E_SYMBOL", c.Name);
                    if (c.Intrinsic && (_functions[target].MutableWrite != null || _functions[target].MutableScalar))
                        throw new CompilerError("E_POINTER_AUTHORITY", "static callable intrinsic cannot bind pointer ABI");
                    if (c.RecordApply && _functions[target].Args.Any(n => n == "_"))
                        throw new CompilerError("E_APPLY_PROFILE", "Record apply requires retained formal names");
                    if (c.Args.Any(a => a is NamedActual) && _functions[target].MutableWrite != null)
                        throw new CompilerError("E_POINTER_AUTHORITY", "named scalar call cannot bind mutable pointer ABI");
                    var callPlan = BindCall(c, _functions[target]);
                    if (Reordered(callPlan.Slots)) _reorderedOwners.Add(owner.Name);
                    if (Reordered(callPlan.Slots) && _functions[target].ParameterTypes?.Contains(CheckedType.Bool) == true)
                        throw new CompilerError("E_TYPE", "reordered bool arguments outside typed profile");
                    for (int argIndex = 0; argIndex < callPlan.Values.Length; argIndex++)
                    {
                        var actual = WalkExpr(callPlan.Values[argIndex], owner, bound, owner.ParameterTypes is null ? depth : depth + 1);
                        if (actual == CheckedType.Float)
                            throw new CompilerError("E_RETURN_TYPE", "float result cannot bind an integer argument");
                        if (actual != _functions[target].ParameterType(callPlan.Slots[argIndex]))
                            throw new CompilerError("E_TYPE", owner.ParameterTypes is null ? "function expects int arguments" : "function argument type mismatch");
                    }
                    if (!(namedStage && owner.Name == NamedStage.Identity && c.Name == NamedStage.Identity))
                        WalkFunction(target);
                    outputEffects[_symbols[owner.Name]] |= outputEffects[target];
                    if (inlineDepth > 0 && outputEffects[target])
                        throw new CompilerError("E_TASK_EFFECT", "pure inline task cannot call an output-producing function");
                    return _functions[target].ReturnType;
                case Sequence seq:
                    foreach (var item in seq.Items)
                        if (WalkExpr(item, owner, bound, depth) != CheckedType.Int)
                            throw new CompilerError("E_TYPE", "sequence members must be int");
                    return CheckedType.Int;
                case RecurLoop loop:
                {
                    if (loop.States.Count is < 1 or > 8 || loop.Exits.Count is < 1 or > 32 ||
                        loop.Updates.Count != loop.States.Count)
                        throw new CompilerError("E_RECUR_ARITY", "invalid bounded loop shape");
                    var loopState = new HashSet<string>(StringComparer.Ordinal);
                    CheckedType Closed(Expression operand)
                    {
                        bool Scoped(Expression x, int d) => d <= 32 && (x switch
                        {
                            Literal => true,
                            Arg a => loopState.Contains(a.Name),
                            Binary b when b.Op is "+" or "-" or "*" or "/" or Binary.DivTrunc or ">" or ">=" or "eq" or "==" =>
                                Scoped(b.Left, d + 1) && Scoped(b.Right, d + 1),
                            _ => false
                        });
                        if (!Scoped(operand, 0))
                            throw new CompilerError("E_VALUE_LOOP_PROFILE", "operand must be closed scalar state");
                        return WalkExpr(operand, owner, loopState, depth + 1);
                    }
                    foreach (var binding in loop.States)
                    {
                        if (Closed(binding.Init) != CheckedType.Int)
                            throw new CompilerError("E_TYPE", "state initializer must be int");
                        if (!loopState.Add(binding.Name))
                            throw new CompilerError("E_RECUR_BINDING", "duplicate state");
                    }
                    foreach (var exit in loop.Exits)
                        if (Closed(exit.Predicate) != CheckedType.Bool || Closed(exit.Result) != CheckedType.Int)
                            throw new CompilerError("E_TYPE", "recur exit requires bool guard and int value");
                    foreach (var next in loop.Updates)
                        if (Closed(next) != CheckedType.Int)
                            throw new CompilerError("E_TYPE", "recur replacement must be int");
                    return CheckedType.Int;
                }
                case ValueMatch m:
                    if (WalkExpr(m.Subject, owner, bound, depth + 1) != CheckedType.Int)
                        throw new CompilerError("E_TYPE", "match subject must be int");
                    HashSet<long> unguarded = [];
                    bool covered = false;
                    foreach (var arm in m.Arms)
                    {
                        if (covered || (arm.Literal is long n && unguarded.Contains(n)))
                            throw new CompilerError("E_MATCH", "unreachable match arm");
                        var armScope = new HashSet<string>(bound, StringComparer.Ordinal);
                        if (arm.Binding != null) armScope.Add(arm.Binding);
                        if (arm.Guard != null &&
                            WalkExpr(arm.Guard, owner, armScope, depth + 1) != CheckedType.Bool)
                            throw new CompilerError("E_TYPE", "match guard must be bool");
                        if (WalkExpr(arm.Result, owner, armScope, depth + 1) != CheckedType.Int)
                            throw new CompilerError("E_TYPE", "match result must be int");
                        if (arm.Guard is null)
                        {
                            if (arm.Literal is long literal) unguarded.Add(literal);
                            else covered = true;
                        }
                    }
                    if (!covered)
                        throw new CompilerError("E_MATCH", "non-exhaustive match: unguarded on _ required");
                    return CheckedType.Int;
                default: throw new CompilerError("E_TYPE", "unsupported expression");
            }
        }
    }

    // The typed scalar grammar has immutable parameters and no assignment.
    // Both checker and emitter use this same narrow top-level guard witness.
    private static string? PositiveDivisorForReturn(Function function, int index)
    {
        if (function.ParameterTypes != null && function.ReturnType == CheckedType.Int &&
            index > 0 && function.Body[index - 1] is TypedIfStmt
            {
                Condition: Binary("<=", Arg parameter, Literal { Number: 0 }),
                No: null
            } guard && guard.Yes.Count == 1 && guard.Yes[0] is ReturnStmt)
        {
            int slot = function.Args.IndexOf(parameter.Name);
            if (slot >= 0 && function.ParameterType(slot) == CheckedType.Int)
                return parameter.Name;
        }
        return null;
    }

    // The direct CIL profile has no typed guest unwind for hardware division
    // faults. Admit signed div only when neither fault can occur.
    private static void CheckIntegerDivision(Binary expression)
    {
        long? divisor = SignedLiteral(expression.Right);
        if (divisor is null)
            throw new CompilerError("E_I64_DIVISION_UNVERIFIED",
                "nonliteral divisor requires typed guest division errors");
        if (divisor == 0)
            throw new CompilerError("E_I64_DIVISION_BY_ZERO", "integer divisor is zero");
        if (divisor != -1) return;

        long? dividend = SignedLiteral(expression.Left);
        if (dividend == long.MinValue)
            throw new CompilerError("E_I64_DIVISION_OVERFLOW", "minimum signed int divided by -1");
        if (dividend is null)
            throw new CompilerError("E_I64_DIVISION_UNVERIFIED",
                "divisor -1 requires proof that the dividend cannot be signed minimum");
    }

    private static long? SignedLiteral(Expression expression) => expression switch
    {
        Literal value => value.Number,
        Binary("-", Literal { Number: 0 }, Literal { Number: >= 0 } magnitude)
            => -magnitude.Number,
        _ => null
    };

    internal void Emit(string destination, string source, string assemblyName = "AttoGuest")
    {
        Check();
        var metadata = new MetadataBuilder();
        var ilStream = new BlobBuilder();
        var bodyStream = new MethodBodyStreamEncoder(ilStream);
        var mvid = new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(source)).AsSpan(0, 16));
        metadata.AddModule(0, metadata.GetOrAddString(assemblyName + ".dll"),
            metadata.GetOrAddGuid(mvid), default, default);
        metadata.AddAssembly(metadata.GetOrAddString(assemblyName),
            new Version(1, 0, 0, 0), default, default, 0, AssemblyHashAlgorithm.None);
        var runtimeRef = metadata.AddAssemblyReference(
            metadata.GetOrAddString("System.Runtime"), new Version(8, 0, 0, 0), default,
            metadata.GetOrAddBlob(new byte[] {0xb0, 0x3f, 0x5f, 0x7f, 0x11, 0xd5, 0x0a, 0x3a}),
            default, default);
        var objectRef = metadata.AddTypeReference(runtimeRef,
            metadata.GetOrAddString("System"), metadata.GetOrAddString("Object"));
        MemberReferenceHandle stackErrorCtor = default;
        if (_functions.Any(f => f.Name == NamedStage.Identity))
        {
            var stackError = metadata.AddTypeReference(runtimeRef,
                metadata.GetOrAddString("System"), metadata.GetOrAddString("InvalidOperationException"));
            var sig = new BlobBuilder();
            new BlobEncoder(sig).MethodSignature(isInstanceMethod:true).Parameters(1,
                r=>r.Void(), p=>p.AddParameter().Type().String());
            stackErrorCtor=metadata.AddMemberReference(stackError,
                metadata.GetOrAddString(".ctor"),metadata.GetOrAddBlob(sig));
        }

        // Only a trusted host-approved CLI profile may bind guest stdout to
        // process-global System.Console. This grant is not a TenantVM
        // capability proof; untrusted tenants must use host-owned channels.
        MemberReferenceHandle consoleWriteLine = default, consoleWriteRecord = default;
        MemberReferenceHandle consoleGetError = default, writerWriteRecord = default;
        MemberReferenceHandle invariantCulture = default, convertInt = default, concatString = default;
        if (_functions.Any(f => f.Body.Any(stmt => stmt is PrintLine or PrintRecord or PrintTemplateRecord)))
        {
            if (!allowStdio)
                throw new CompilerError("E_PERMISSION", "stdio requires host --allow-stdio");
            var consoleRef = metadata.AddAssemblyReference(
                metadata.GetOrAddString("System.Console"), new Version(8, 0, 0, 0),
                default, metadata.GetOrAddBlob(new byte[] {
                    0xb0, 0x3f, 0x5f, 0x7f, 0x11, 0xd5, 0x0a, 0x3a
                }), default, default);
            var consoleType = metadata.AddTypeReference(consoleRef,
                metadata.GetOrAddString("System"), metadata.GetOrAddString("Console"));
            var signature = new BlobBuilder();
            new BlobEncoder(signature).MethodSignature().Parameters(1,
                ret => ret.Void(),
                pars => pars.AddParameter().Type().Int64());
            consoleWriteLine = metadata.AddMemberReference(consoleType,
                metadata.GetOrAddString("WriteLine"), metadata.GetOrAddBlob(signature));
            if (_functions.Any(f => f.Body.Any(stmt => stmt is PrintRecord or PrintTemplateRecord)))
            {
                var recordSignature = new BlobBuilder();
                new BlobEncoder(recordSignature).MethodSignature().Parameters(1,
                    ret => ret.Void(), pars => pars.AddParameter().Type().String());
                consoleWriteRecord = metadata.AddMemberReference(consoleType,
                    metadata.GetOrAddString("Write"), metadata.GetOrAddBlob(recordSignature));
            }
            if (_functions.Any(f => f.Body.Any(stmt => stmt is PrintRecord { Target: not StdioTarget.Stdout })))
            {
                // In this restricted process-global profile both logical error
                // and metadata targets share the same Console.Error writer.
                // Never probe fd3 or silently discover an unrelated descriptor.
                var writerType = metadata.AddTypeReference(runtimeRef,
                    metadata.GetOrAddString("System.IO"), metadata.GetOrAddString("TextWriter"));
                var getterSig = new BlobBuilder();
                new BlobEncoder(getterSig).MethodSignature().Parameters(0,
                    ret => ret.Type().Type(writerType, false), _ => {});
                consoleGetError = metadata.AddMemberReference(consoleType,
                    metadata.GetOrAddString("get_Error"), metadata.GetOrAddBlob(getterSig));
                var writerSig = new BlobBuilder();
                new BlobEncoder(writerSig).MethodSignature(isInstanceMethod:true).Parameters(1,
                    ret => ret.Void(), pars => pars.AddParameter().Type().String());
                writerWriteRecord = metadata.AddMemberReference(writerType,
                    metadata.GetOrAddString("Write"), metadata.GetOrAddBlob(writerSig));
            }
            if (_functions.Any(f => f.Body.Any(stmt => stmt is PrintTemplateRecord)))
            {
                TypeReferenceHandle TypeRef(string ns, string name) =>
                    metadata.AddTypeReference(runtimeRef, metadata.GetOrAddString(ns), metadata.GetOrAddString(name));
                var culture = TypeRef("System.Globalization", "CultureInfo");
                var provider = TypeRef("System", "IFormatProvider");
                var convert = TypeRef("System", "Convert");
                var str = TypeRef("System", "String");
                var cultureSig = new BlobBuilder();
                new BlobEncoder(cultureSig).MethodSignature().Parameters(0,
                    ret => ret.Type().Type(culture, false), _ => {});
                invariantCulture = metadata.AddMemberReference(culture, metadata.GetOrAddString("get_InvariantCulture"),
                    metadata.GetOrAddBlob(cultureSig));
                var convertSig = new BlobBuilder();
                new BlobEncoder(convertSig).MethodSignature().Parameters(2, ret => ret.Type().String(),
                    pars => { pars.AddParameter().Type().Int64(); pars.AddParameter().Type().Type(provider, false); });
                convertInt = metadata.AddMemberReference(convert, metadata.GetOrAddString("ToString"), metadata.GetOrAddBlob(convertSig));
                var concatSig = new BlobBuilder();
                new BlobEncoder(concatSig).MethodSignature().Parameters(2, ret => ret.Type().String(),
                    pars => { pars.AddParameter().Type().String(); pars.AddParameter().Type().String(); });
                concatString = metadata.AddMemberReference(str, metadata.GetOrAddString("Concat"), metadata.GetOrAddBlob(concatSig));
            }
        }

        // Four immutable local slots plus the disjoint nested match slots.
        // One initialized i64 slot per maximum nested match level.
        // Storing the subject once prevents repeated calls or side effects.
        var localSig = new BlobBuilder();
        var locals = new BlobEncoder(localSig).LocalVariableSignature(21);
        for (int i = 0; i < 21; i++) locals.AddVariable().Type().Int64();
        var localSigHandle = metadata.AddStandaloneSignature(metadata.GetOrAddBlob(localSig));
        // Separate signature for methods containing a state loop. State and
        // replacement scratch slots are disjoint from ordinary/match locals.
        var loopSig = new BlobBuilder();
        var loopLocals = new BlobEncoder(loopSig).LocalVariableSignature(37);
        for (int i = 0; i < 37; i++) loopLocals.AddVariable().Type().Int64();
        var loopSigHandle = metadata.AddStandaloneSignature(metadata.GetOrAddBlob(loopSig));
        // Only methods with a reordered call receive additional i64 stack locals.
        // Scratch never overlaps ordinary, match or loop locals.
        var callSig = new BlobBuilder();
        const int NamedLocalSlots = 4;
        const int callLocalCount = CallScratchBase + CallScratchWidth * CallScratchLevels;
        var callLocals = new BlobEncoder(callSig).LocalVariableSignature(callLocalCount);
        for (int i = 0; i < callLocalCount; i++) callLocals.AddVariable().Type().Int64();
        var callSigHandle = metadata.AddStandaloneSignature(metadata.GetOrAddBlob(callSig));
        // Lowered select arms bind more than four names. The extra names live after
        // every scratch range, and the method reserves exactly as many as it has.
        StandaloneSignatureHandle WideLocals(int names)
        {
            int count = callLocalCount + names - NamedLocalSlots;
            var blob = new BlobBuilder();
            var wide = new BlobEncoder(blob).LocalVariableSignature(count);
            for (int i = 0; i < count; i++) wide.AddVariable().Type().Int64();
            return metadata.AddStandaloneSignature(metadata.GetOrAddBlob(blob));
        }
        static bool ContainsLoop(Expression e) => e switch
        {
            RecurLoop => true,
            Binary b => ContainsLoop(b.Left) || ContainsLoop(b.Right),
            Call c => c.Args.Any(ContainsLoop),
            NamedActual n => ContainsLoop(n.Value),
            Sequence seq => seq.Items.Any(ContainsLoop),
            ValueMatch m => ContainsLoop(m.Subject) || m.Arms.Any(a =>
                (a.Guard != null && ContainsLoop(a.Guard)) || ContainsLoop(a.Result)),
            _ => false
        };
        static bool StatementLoop(Statement stmt) => stmt switch
        {
            LocalBinding l => ContainsLoop(l.Initializer),
            PrintLine p => ContainsLoop(p.Value),
            ReturnStmt r => ContainsLoop(r.Value),
            MutablePointerCall m => m.Scalar != null && ContainsLoop(m.Scalar),
            _ => false
        };

        bool hasPlacement=_functions.Any(f=>f.Placement!=null);
        TypeReferenceHandle valueTypeRef=default;
        FieldDefinitionHandle pointX=default, pointY=default;
        StandaloneSignatureHandle placementLocalSig=default;
        var pointType=MetadataTokens.TypeDefinitionHandle(3);
        if (hasPlacement)
        {
            valueTypeRef=metadata.AddTypeReference(runtimeRef,metadata.GetOrAddString("System"),metadata.GetOrAddString("ValueType"));
            var fieldSig=new BlobBuilder();
            new BlobEncoder(fieldSig).FieldSignature().Int64();
            var fieldBlob=metadata.GetOrAddBlob(fieldSig);
            pointX=metadata.AddFieldDefinition(FieldAttributes.Public,metadata.GetOrAddString("x"),fieldBlob);
            pointY=metadata.AddFieldDefinition(FieldAttributes.Public,metadata.GetOrAddString("y"),fieldBlob);
            var sig=new BlobBuilder();
            var vars=new BlobEncoder(sig).LocalVariableSignature(33);
            vars.AddVariable().Type().Type(pointType,isValueType:true);
            for(int i=0;i<32;i++) vars.AddVariable().Type().Int64();
            placementLocalSig=metadata.AddStandaloneSignature(metadata.GetOrAddBlob(sig));
        }
        List<int> bodyOffsets = [];
        foreach (var f in _functions)
        {
            var code = new BlobBuilder();
            var il = new InstructionEncoder(code, new ControlFlowBuilder());
            var bindings = new Dictionary<string, int>(StringComparer.Ordinal);
            if (f.Placement is PointPlacement placement)
            {
                placement.Verify();
                int next=1;
                foreach (var step in placement.Steps)
                {
                    switch(step.Op)
                    {
                        case PointOp.Construct:
                            il.LoadLocalAddress(0); il.LoadConstantI8(step.X); il.OpCode(ILOpCode.Stfld); il.Token(pointX);
                            il.LoadLocalAddress(0); il.LoadConstantI8(step.Y); il.OpCode(ILOpCode.Stfld); il.Token(pointY);
                            break;
                        case PointOp.CopyField:
                            il.LoadLocalAddress(0); il.OpCode(ILOpCode.Ldfld); il.Token(step.Field==0?pointX:pointY);
                            il.StoreLocal(next++); break;
                        case PointOp.Destroy:
                        case PointOp.Free:
                            il.LoadLocalAddress(0); il.OpCode(ILOpCode.Initobj); il.Token(pointType); break;
                        case PointOp.Bind:
                        case PointOp.Detach: break;
                    }
                }
                il.LoadLocal(1+placement.Result[0]);
                if(placement.Result.Count==2) { il.LoadLocal(1+placement.Result[1]); il.OpCode(ILOpCode.Add_ovf); }
                il.OpCode(ILOpCode.Ret);
                bodyOffsets.Add(bodyStream.AddMethodBody(il,maxStack:64,localVariablesSignature:placementLocalSig));
                continue;
            }
            if (f.Name == NamedStage.Identity)
            {
                var admitted = il.DefineLabel();
                il.LoadArgument(1);il.LoadConstantI8(NamedStage.MaxEdges);
                il.Branch(ILOpCode.Ble,admitted);
                il.LoadString(metadata.GetOrAddUserString("E_STACK"));
                il.OpCode(ILOpCode.Newobj);il.Token(stackErrorCtor);
                il.OpCode(ILOpCode.Throw);
                il.MarkLabel(admitted);
            }
            if (f.MutableWrite is long write)
            {
                il.LoadArgument(0);
                if (f.MutableScalar) il.LoadArgument(1); else il.LoadConstantI8(write);
                il.OpCode(ILOpCode.Stind_i8);
                il.OpCode(ILOpCode.Ret);
            }
            void EmitTypedBlock(List<Statement> body)
            {
                foreach (var statement in body)
                {
                    switch (statement)
                    {
                        case TypedIfStmt branch:
                            var otherwise = il.DefineLabel();
                            Generate(branch.Condition, f, il, bindings, 0);
                            il.Branch(ILOpCode.Brfalse, otherwise);
                            EmitTypedBlock(branch.Yes);
                            if (branch.No == null)
                            {
                                il.MarkLabel(otherwise);
                            }
                            else if (TypedIfStmt.Returns(branch.Yes))
                            {
                                il.MarkLabel(otherwise);
                                EmitTypedBlock(branch.No);
                            }
                            else
                            {
                                var join = il.DefineLabel();
                                il.Branch(ILOpCode.Br, join);
                                il.MarkLabel(otherwise);
                                EmitTypedBlock(branch.No);
                                il.MarkLabel(join);
                            }
                            break;
                        case ConditionalReturnStmt guard:
                            var skip = il.DefineLabel();
                            Generate(guard.Condition, f, il, bindings, 0);
                            il.Branch(ILOpCode.Brfalse, skip);
                            Generate(guard.Value, f, il, bindings, 0);
                            il.OpCode(ILOpCode.Ret);
                            il.MarkLabel(skip);
                            break;
                        case CallStmt call:
                            Generate(call.Call, f, il, bindings, 0);
                            if (_functions[_symbols[call.Call.Name]].ReturnType != CheckedType.Void)
                                il.OpCode(ILOpCode.Pop);
                            break;
                        case VoidReturnStmt:
                            il.OpCode(ILOpCode.Ret);
                            break;
                        case ReturnStmt ret:
                            Generate(ret.Value, f, il, bindings, 0);
                            il.OpCode(ILOpCode.Ret);
                            break;
                        default: throw new CompilerError("E_INTERNAL", "unchecked typed return block");
                    }
                }
            }
            for (int statementIndex = 0; statementIndex < f.Body.Count; statementIndex++)
            {
                var statement = f.Body[statementIndex];
                switch (statement)
                {
                    case LocalBinding l:
                        Generate(l.Initializer, f, il, bindings, 0);
                        int slot = bindings.Count < NamedLocalSlots || f.StructLocals > 0
                            ? bindings.Count : callLocalCount + bindings.Count - NamedLocalSlots;
                        il.StoreLocal(slot);
                        bindings.Add(l.Name, slot);
                        break;
                    case MutablePointerCall m:
                        il.LoadLocalAddress(bindings[m.Storage]);
                        if (m.Scalar != null) Generate(m.Scalar, f, il, bindings, 0);
                        il.Call(MetadataTokens.MethodDefinitionHandle(_symbols[m.Helper] + 1));
                        break;
                    case PrintRecord record:
                        if (record.Text.Length != 0)
                        {
                            if (record.Target == StdioTarget.Stdout)
                            {
                                il.LoadString(metadata.GetOrAddUserString(record.Text));
                                il.Call(consoleWriteRecord);
                            }
                            else
                            {
                                il.Call(consoleGetError);
                                il.LoadString(metadata.GetOrAddUserString(record.Text));
                                il.OpCode(ILOpCode.Callvirt);
                                il.Token(writerWriteRecord);
                            }
                        }
                        break;
                    case PrintTemplateRecord template:
                        // Build the complete bounded record before a single sink call.
                        il.LoadString(metadata.GetOrAddUserString(template.Segments[0]));
                        for (int hole = 0; hole < template.Holes.Count; hole++)
                        {
                            Generate(template.Holes[hole], f, il, bindings, 0);
                            il.Call(invariantCulture);
                            il.Call(convertInt);
                            il.Call(concatString);
                            string tail = template.Segments[hole + 1];
                            if (hole + 1 == template.Holes.Count && template.Newline) tail += "\n";
                            il.LoadString(metadata.GetOrAddUserString(tail));
                            il.Call(concatString);
                        }
                        il.Call(consoleWriteRecord);
                        break;
                    case InlineTaskStmt t:
                        GenerateInline(t.Task, f, il, bindings, 0, false);
                        break;
                    case PrintLine p:
                        Generate(p.Value, f, il, bindings, 0);
                        il.Call(consoleWriteLine);
                        break;
                    case TypedIfStmt or CallStmt or VoidReturnStmt:
                        EmitTypedBlock([statement]);
                        break;
                    case ConditionalReturnStmt conditional:
                        var skip = il.DefineLabel();
                        Generate(conditional.Condition, f, il, bindings, 0);
                        il.Branch(ILOpCode.Brfalse, skip);
                        Generate(conditional.Value, f, il, bindings, 0);
                        il.OpCode(ILOpCode.Ret);
                        il.MarkLabel(skip);
                        break;
                    case ReturnStmt r:
                        if (f.ReturnType == CheckedType.Float && r.Value is Binary("/", var numerator, var denominator))
                        {
                            Generate(numerator, f, il, bindings, 0);
                            il.OpCode(ILOpCode.Conv_r8);
                            Generate(denominator, f, il, bindings, 0);
                            il.OpCode(ILOpCode.Conv_r8);
                            il.OpCode(ILOpCode.Div);
                        }
                        else
                            Generate(r.Value, f, il, bindings, 0, positive: bindings.Count == 0
                                ? PositiveDivisorForReturn(f, statementIndex) : null);
                        il.OpCode(ILOpCode.Ret);
                        break;
                    default:
                        throw new CompilerError("E_INTERNAL", "unchecked statement");
                }
            }
            var signatureHandle = f.StructLocals == 0 && bindings.Count > NamedLocalSlots ? WideLocals(bindings.Count) :
                _reorderedOwners.Contains(f.Name) ? callSigHandle :
                f.Body.Any(StatementLoop) ? loopSigHandle : localSigHandle;
            if (f.StructLocals > 21)
            {
                // Only the straight-line closed struct profile can opt in. Do not
                // change the match, call or loop scratch layout of ordinary methods.
                if (f.StructLocals > ClosedStructs.MaxStructLocals || f.Body.Count != f.StructLocals + 1 ||
                    f.Body[^1] is not ReturnStmt || f.Body.Take(f.StructLocals).Any(s => s is not LocalBinding) ||
                    signatureHandle != localSigHandle)
                    throw new CompilerError("E_INTERNAL", "invalid closed struct locals");
                var flat = new BlobBuilder();
                var flatLocals = new BlobEncoder(flat).LocalVariableSignature(f.StructLocals);
                for (int i = 0; i < f.StructLocals; i++) flatLocals.AddVariable().Type().Int64();
                signatureHandle = metadata.AddStandaloneSignature(metadata.GetOrAddBlob(flat));
            }
            bodyOffsets.Add(bodyStream.AddMethodBody(il, maxStack: f.ParameterTypes is null ? 64 : 256,
                localVariablesSignature: signatureHandle));
        }
        int nextParameter = 1;
        for (int i = 0; i < _functions.Count; i++)
        {
            var f = _functions[i];
            var signature = new BlobBuilder();
            new BlobEncoder(signature).MethodSignature().Parameters(
                f.Args.Count + (f.Name == NamedStage.Identity ? 1 : 0),
                r => { if (f.ReturnType == CheckedType.Void) r.Void(); else if (f.ReturnType == CheckedType.Bool) r.Type().Boolean(); else if (f.ReturnType == CheckedType.Float) r.Type().Double(); else r.Type().Int64(); },
                p => {
                    for (int argIndex = 0; argIndex < f.Args.Count; argIndex++)
                    {
                        var type = p.AddParameter().Type(isByRef: f.MutableWrite != null && f.Args[argIndex] == "$exclusive_slot");
                        if (f.ParameterType(argIndex) == CheckedType.Bool) type.Boolean(); else type.Int64();
                    }
                    if (f.Name == NamedStage.Identity) p.AddParameter().Type().Int64();
                });
            metadata.AddMethodDefinition((f.MutableWrite != null || f.CompilerGenerated ? MethodAttributes.Private : MethodAttributes.Public) |
                MethodAttributes.Static | MethodAttributes.HideBySig,
                MethodImplAttributes.IL, metadata.GetOrAddString(f.Name),
                metadata.GetOrAddBlob(signature), bodyOffsets[i],
                MetadataTokens.ParameterHandle(nextParameter));
            for (int j = 0; j < f.Args.Count; j++)
            {
                metadata.AddParameter(ParameterAttributes.None, metadata.GetOrAddString(f.Args[j]), j + 1);
                nextParameter++;
            }
            if (f.Name == NamedStage.Identity)
            {
                metadata.AddParameter(ParameterAttributes.None,metadata.GetOrAddString("$depth"),f.Args.Count+1);
                nextParameter++;
            }
        }
        metadata.AddTypeDefinition(default, default, metadata.GetOrAddString("<Module>"),
            default, MetadataTokens.FieldDefinitionHandle(1), MetadataTokens.MethodDefinitionHandle(1));
        metadata.AddTypeDefinition(TypeAttributes.Public | TypeAttributes.Class |
            TypeAttributes.Abstract | TypeAttributes.Sealed | TypeAttributes.BeforeFieldInit,
            metadata.GetOrAddString("AttoGenerated"), metadata.GetOrAddString("Functions"),
            objectRef, MetadataTokens.FieldDefinitionHandle(1), MetadataTokens.MethodDefinitionHandle(1));

        if(hasPlacement)
            metadata.AddTypeDefinition(TypeAttributes.NotPublic | TypeAttributes.Sealed | TypeAttributes.SequentialLayout | TypeAttributes.BeforeFieldInit,
                metadata.GetOrAddString("AttoGenerated"),metadata.GetOrAddString("Point"),
                valueTypeRef,pointX,MetadataTokens.MethodDefinitionHandle(_functions.Count+1));
        var builder = new ManagedPEBuilder(
            new PEHeaderBuilder(imageCharacteristics: Characteristics.ExecutableImage | Characteristics.Dll),
            new MetadataRootBuilder(metadata), ilStream, flags: CorFlags.ILOnly,
            deterministicIdProvider: static blobs =>
            {
                // ManagedPEBuilder's default content ID is time-based. Hash
                // the actual ordered PE blob bytes instead of a clock or path.
                using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
                foreach (var blob in blobs)
                    hash.AppendData(blob.GetBytes().AsSpan());
                return BlobContentId.FromHash(hash.GetHashAndReset());
            });
        var output = new BlobBuilder();
        builder.Serialize(output);
        var finalPath = Path.GetFullPath(destination);
        // A successfully compiled guest must never clobber a previously
        // published DLL, nor may failed admission delete an older artifact.
        // Parents are pre-existing trusted build directories; a hostile parent
        // requires an additional directory-descriptor/ACL security boundary.
        var parent = Path.GetDirectoryName(finalPath)!;
        if (!Directory.Exists(parent))
            throw new CompilerError("E_OUTPUT", "output directory must already exist");
        if (File.Exists(finalPath) || Directory.Exists(finalPath))
            throw new CompilerError("E_OUTPUT", "refusing to overwrite existing guest");
        var temporary = finalPath + ".tmp";
        bool ownTemporary = false;
        try
        {
            // CreateNew is exclusive: a competing regular file or symlink
            // at the temporary pathname cannot be truncated by our writer.
            using (var stream = new FileStream(temporary, FileMode.CreateNew,
                       FileAccess.Write, FileShare.None))
            {
                ownTemporary = true;
                output.WriteContentTo(stream);
                stream.Flush(flushToDisk: true);
            }
            // No-overwrite publication, including the race between the
            // earlier output existence check and the final move.
            File.Move(temporary, finalPath, overwrite: false);
            ownTemporary = false;
        }
        finally
        {
            if (ownTemporary && File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private void GenerateInline(InlineTask task, Function owner, InstructionEncoder il,
        Dictionary<string, int> bindings, int matchDepth, bool valueRequired)
    {
        foreach (var child in task.Prelude) GenerateInline(child, owner, il, bindings, matchDepth, false);
        if (task.Result is null)
        {
            if (valueRequired) throw new CompilerError("E_TASK_RETURN_TYPE", "void inline value");
            return;
        }
        Generate(task.Result, owner, il, bindings, matchDepth);
        if (!valueRequired) il.OpCode(ILOpCode.Pop);
    }

    private void Generate(Expression e, Function f, InstructionEncoder il,
        Dictionary<string, int> bindings, int matchDepth, int callDepth = 0, string? positive = null)
    {
        switch (e)
        {
            case Literal c: il.LoadConstantI8(c.Number); return;
            case BoolLiteral b: il.LoadConstantI4(b.Value ? 1 : 0); return;
            case ValueIf choice:
            {
                var otherwise = il.DefineLabel();
                var join = il.DefineLabel();
                Generate(choice.Condition, f, il, bindings, matchDepth, callDepth);
                il.Branch(ILOpCode.Brfalse, otherwise);
                Generate(choice.Yes, f, il, bindings, matchDepth, callDepth);
                il.Branch(ILOpCode.Br, join);
                il.MarkLabel(otherwise);
                Generate(choice.No, f, il, bindings, matchDepth, callDepth);
                il.MarkLabel(join);
                return;
            }
            case ArmLet local:
            {
                // The typed scalar grammar excludes match. Reuse its lexical scratch slots.
                if (matchDepth >= 16) throw new CompilerError("E_LIMIT", "conditional local depth");
                Generate(local.Init, f, il, bindings, matchDepth, callDepth);
                il.StoreLocal(4 + matchDepth);
                var inner = new Dictionary<string, int>(bindings, StringComparer.Ordinal)
                    { [local.Name] = 4 + matchDepth };
                Generate(local.Body, f, il, inner, matchDepth + 1, callDepth);
                return;
            }
            case BooleanNot n:
                Generate(n.Value, f, il, bindings, matchDepth, callDepth);
                il.LoadConstantI4(0); il.OpCode(ILOpCode.Ceq); return;
            case InlineTask task: GenerateInline(task, f, il, bindings, matchDepth, true); return;
            case Arg a:
                if (bindings.TryGetValue(a.Name, out var slot)) il.LoadLocal(slot);
                else il.LoadArgument(f.Args.IndexOf(a.Name));
                return;
            case Binary b:
                if (b.Op is "&&" or "||")
                {
                    var shortCircuit = il.DefineLabel();
                    var logicalJoin = il.DefineLabel();
                    Generate(b.Left, f, il, bindings, matchDepth, callDepth);
                    il.Branch(b.Op == "&&" ? ILOpCode.Brfalse : ILOpCode.Brtrue, shortCircuit);
                    Generate(b.Right, f, il, bindings, matchDepth, callDepth);
                    il.Branch(ILOpCode.Br, logicalJoin);
                    il.MarkLabel(shortCircuit);
                    il.LoadConstantI4(b.Op == "&&" ? 0 : 1);
                    il.MarkLabel(logicalJoin);
                    return;
                }
                if (b.Op == Binary.DivTrunc && !(positive != null && b.Right is Arg divisor &&
                    divisor.Name == positive && !bindings.ContainsKey(divisor.Name)))
                    CheckIntegerDivision(b);
                Generate(b.Left, f, il, bindings, matchDepth, callDepth);
                Generate(b.Right, f, il, bindings, matchDepth, callDepth);
                if (b.Op is ">=" or "<=" or "neq" or "!=")
                {
                    il.OpCode(b.Op == ">=" ? ILOpCode.Clt : b.Op == "<=" ? ILOpCode.Cgt : ILOpCode.Ceq);
                    il.LoadConstantI4(0);
                    il.OpCode(ILOpCode.Ceq);
                    return;
                }
                il.OpCode(b.Op switch
                {
                    "+" => ILOpCode.Add_ovf,
                    "-" => ILOpCode.Sub_ovf,
                    "*" => ILOpCode.Mul_ovf,
                    Binary.DivTrunc => ILOpCode.Div,
                    ">" => ILOpCode.Cgt,
                    "<" => ILOpCode.Clt,
                    "eq" or "==" => ILOpCode.Ceq,
                    _ => throw new CompilerError("E_PARSE", b.Op)
                });
                return;
            case Call c:
            {
                int target = _symbols[c.Name];
                var plan = BindCall(c, _functions[target]);
                if (!Reordered(plan.Slots))
                {
                    foreach (var arg in plan.Values)
                        Generate(arg, f, il, bindings, matchDepth, callDepth);
                }
                else
                {
                    if (callDepth >= CallScratchLevels)
                        throw new CompilerError("E_NAMED_DEPTH", "nested reordered call limit");
                    int scratch = CallScratchBase + CallScratchWidth * callDepth;
                    // Evaluate exactly once, lexically, before loading ABI slots.
                    // A nested reordered call uses the next disjoint scratch range.
                    for (int i = 0; i < plan.Values.Length; i++)
                    {
                        Generate(plan.Values[i], f, il, bindings, matchDepth, callDepth + 1);
                        il.StoreLocal(scratch + plan.Slots[i]);
                    }
                    for (int formalSlot = 0; formalSlot < plan.Values.Length; formalSlot++)
                        il.LoadLocal(scratch + formalSlot);
                }
                if (c.Name == NamedStage.Identity)
                {
                    if (f.Name == NamedStage.Identity)
                    {
                        il.LoadArgument(1);il.LoadConstantI8(1);il.OpCode(ILOpCode.Add_ovf);
                    }
                    else il.LoadConstantI8(0);
                }
                il.Call(MetadataTokens.MethodDefinitionHandle(target + 1));
                return;
            }
            case Sequence seq:
                for (int i = 0; i < seq.Items.Count; i++)
                {
                    Generate(seq.Items[i], f, il, bindings, matchDepth, callDepth);
                    if (i + 1 != seq.Items.Count) il.OpCode(ILOpCode.Pop);
                }
                return;
            case RecurLoop loop:
            {
                const int stateBase = 21, scratchBase = 29;
                // Closed operands exclude nested loops, external bindings and
                // calls. Every slot is initialized before it is read.
                var scope = new Dictionary<string, int>(StringComparer.Ordinal);
                for (int i = 0; i < loop.States.Count; i++)
                {
                    var state = loop.States[i];
                    Generate(state.Init, f, il, scope, matchDepth, callDepth);
                    il.StoreLocal(stateBase + i);
                    scope.Add(state.Name, stateBase + i);
                }
                var header = il.DefineLabel();
                var result = il.DefineLabel();
                il.MarkLabel(header);
                foreach (var exit in loop.Exits)
                {
                    var next = il.DefineLabel();
                    Generate(exit.Predicate, f, il, scope, matchDepth, callDepth);
                    il.Branch(ILOpCode.Brfalse, next);
                    Generate(exit.Result, f, il, scope, matchDepth, callDepth);
                    il.Branch(ILOpCode.Br, result);
                    il.MarkLabel(next);
                }
                for (int i = 0; i < loop.Updates.Count; i++)
                {
                    Generate(loop.Updates[i], f, il, scope, matchDepth, callDepth);
                    il.StoreLocal(scratchBase + i);
                }
                for (int i = 0; i < loop.Updates.Count; i++)
                {
                    il.LoadLocal(scratchBase + i);
                    il.StoreLocal(stateBase + i);
                }
                il.Branch(ILOpCode.Br, header);
                il.MarkLabel(result);
                return;
            }
            case ValueMatch m:
                if (matchDepth >= 16) throw new CompilerError("E_LIMIT", "match nesting limit");
                Generate(m.Subject, f, il, bindings, matchDepth + 1, callDepth);
                il.StoreLocal(4 + matchDepth);
                var done = il.DefineLabel();
                foreach (var arm in m.Arms)
                {
                    var next = il.DefineLabel();
                    if (arm.Literal is long literal)
                    {
                        il.LoadLocal(4 + matchDepth);
                        il.LoadConstantI8(literal);
                        il.Branch(ILOpCode.Bne_un, next);
                    }
                    var armBindings = new Dictionary<string, int>(bindings, StringComparer.Ordinal);
                    if (arm.Binding != null) armBindings[arm.Binding] = 4 + matchDepth;
                    if (arm.Guard != null)
                    {
                        Generate(arm.Guard, f, il, armBindings, matchDepth + 1, callDepth);
                        il.Branch(ILOpCode.Brfalse, next);
                    }
                    Generate(arm.Result, f, il, armBindings, matchDepth + 1, callDepth);
                    il.Branch(ILOpCode.Br, done);
                    il.MarkLabel(next);
                }
                // The checker requires an unguarded catchall, making this
                // unreachable. Retain an explicit trap if invariants drift.
                il.OpCode(ILOpCode.Ldnull);
                il.OpCode(ILOpCode.Throw);
                il.MarkLabel(done);
                return;
            default: throw new CompilerError("E_TYPE", "unexpected expression");
        }
    }
}

internal static class Program
{
    private static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--diagnostic-format=jsonl")
            return PortableDiagnosticCheck.Run(args);
        if (args.Contains("--venv-compiler-facts-v1", StringComparer.Ordinal))
        {
            if (args.Length != 1) { Console.Error.WriteLine("--venv-compiler-facts-v1 must be used alone"); return 64; }
            var arch = System.Runtime.InteropServices.RuntimeInformation.ProcessArchitecture switch
            {
                System.Runtime.InteropServices.Architecture.X64 => "x86_64",
                System.Runtime.InteropServices.Architecture.Arm64 => "aarch64",
                System.Runtime.InteropServices.Architecture.X86 => "x86",
                _ => "unknown"
            };
            string os = OperatingSystem.IsLinux() ? "linux" : OperatingSystem.IsWindows() ? "windows" :
                OperatingSystem.IsMacOS() ? "macos" : "unknown";
            string version = typeof(Program).Assembly.GetName().Version?.ToString() ?? "unverified";
            Console.Write($"atto-compiler-facts-v1\nbackend=net\nversion={version}\ncompiler_host_arch={arch}\ncompiler_host_os={os}\noutput_family=cil-subset\nsource_commit=unverified\nartifact_sha256=unverified\nruntime_abi=unverified\nmemory_abi=unverified\nmemory_enforcement=unverified\nguest_aot=unverified\nguest_zero_gc=unverified\ncompiler_execution=not-authorized\n");
            return 0;
        }
        if (args.Length > 0 && args[0] is "--checked-i32-cil-v1" or "--static-checked-i32-cil-v1" or "--static-checked-i32-scale-cil-v1")
            return CheckedI32Compiler.Run(args);
        if (args.Length > 0 && args[0] == "--bounded-fp64-cil-v1") return Parser.RunBoundedFp64(args);
        if (args.Length > 0 && (args[0] == "--sequence-cil-v1" || args[0] == "--sequence-heap32-cil-v1")) return SequenceCompiler.Run(args);
        if (args.Length > 0 && args[0] == "--index-facts-v1")
            return IndexDeclarationsV1.Run(args);
        if (args.Length == 3 && args[0] == "--counted-ready-v1") return CountedReadyCompiler.Run(args[1], args[2]);
        string assemblyName = "AttoGuest";
        if (args.Length == 3 && args[0].StartsWith("--assembly-name=", StringComparison.Ordinal))
        {
            assemblyName = args[0]["--assembly-name=".Length..];
            if (assemblyName.Length < 1 || assemblyName.Length > 64 ||
                !(assemblyName[0] is >= 'A' and <= 'Z' or >= 'a' and <= 'z') ||
                assemblyName.Any(c => !(c is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' or '_')))
            { Console.Error.WriteLine("E_ASSEMBLY_NAME: invalid simple guest name"); return 64; }
            args = args[1..];
        }
        bool selectArms = args.Length == 3 && args[0] == "--select-arms-v1";
        if (selectArms) args = args[1..];
        bool typedScalar = args.Length == 3 && args[0] == "--typed-scalar-v1";
        if (typedScalar) args = args[1..];
        if ((args.Length != 2 && args.Length != 3) ||
            !args[0].EndsWith(".atto", StringComparison.Ordinal) ||
            !args[1].EndsWith(".dll", StringComparison.Ordinal) ||
            (args.Length == 3 && args[2] != "--allow-stdio"))
        {
            Console.Error.WriteLine("usage: atto-cil input.atto output.dll [--allow-stdio] | atto-cil --typed-scalar-v1 input.atto output.dll | atto-cil --select-arms-v1 input.atto output.dll");
            return 64;
        }
        string source = "";
        try
        {
            if (new FileInfo(args[0]).Length > 65536)
                throw new CompilerError("E_LIMIT", "64 KiB source limit");
            source = File.ReadAllText(args[0], new UTF8Encoding(false, true));
            // Actor state attachments have a checked target grammar but no
            // verified CIL state layout, startup guard or actor mailbox ABI.
            // Refuse before any generated guest bytes are written.
            if (ActorStateAdmission.Inspect(source) is not null)
                throw new CompilerError("E_UNSUPPORTED_ACTOR_STATE",
                    "attached actor state parsed, but guarded CIL lowering and actor lifecycle are unavailable");
            // Select arms are checked and lowered before the ordinary parser runs.
            string program = selectArms ? SelectArmsV1.Lower(source) : source;
            // Lowered select arms are typed scalar code with one `val` per received value.
            typedScalar |= selectArms;
            var parser = new Parser(program, typedScalar: typedScalar, localLimit: selectArms ? 64 : 4);
            var fns = typedScalar ? parser.ParseTypedScalar() : parser.Parse();
            new CIL(fns, allowStdio: args.Length == 3).Emit(args[1], source, assemblyName);
            foreach (int offset in parser.RedundantReturnOffsets)
                Console.Error.WriteLine($"W_REDUNDANT_RETURN: redundant caret after return at source offset {offset}");
            Console.WriteLine($"ATTO_DIRECT_CIL_PASS functions={fns.Count}");
            return 0;
        }
        catch (CompilerError refusal)
        {
            var e = UnsupportedFeature.Explain(refusal, source);
            Console.Error.WriteLine($"{e.Code}: {e.Message}");
            return 2;
        }
        catch (SelectArmsError e) { Console.Error.WriteLine(e.Message); return 2; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or DecoderFallbackException)
        { Console.Error.WriteLine($"E_IO: {e.Message}"); return 3; }
    }
}

using System.Globalization;

namespace Ores.Net.Compiler;

// Non-executable source AST. The production arithmetic parser and emitter stay
// unchanged until structured CFG lowering has an independent verification gate.
public abstract record StructuredExpr(int Offset, IrValueType Type);
public sealed record StructuredInt(int At, long Value) : StructuredExpr(At, IrValueType.I64);
public sealed record StructuredBool(int At, bool Value) : StructuredExpr(At, IrValueType.Bool);
// A closed, allocation-free Option<int> source type. Lowering expands it into
// two independently verified SSA primitives (tag + payload), never a sentinel.
// No Option<T> ABI, nested Option, type erasure or implicit unwrap is authorized.
public sealed record StructuredSome(int At, StructuredExpr Payload)
    : StructuredExpr(At, IrValueType.OptionI64);
public sealed record StructuredNone(int At) : StructuredExpr(At, IrValueType.OptionI64);
// A bounded fixed-size array is lowered as immutable scalar SSA components.
// Neither a CLR array nor actor-heap allocation is exposed to guest source.
public sealed record StructuredFixedArray(int At, IReadOnlyList<StructuredExpr> Elements)
    : StructuredExpr(At, IrValueType.FixedArrayI64);
public sealed record StructuredArrayGet(int At, StructuredExpr Array, StructuredExpr Index)
    : StructuredExpr(At, IrValueType.OptionI64);
public sealed record StructuredOptionPresent(int At, StructuredExpr Option)
    : StructuredExpr(At, IrValueType.Bool);
public sealed record StructuredOptionAbsent(int At, StructuredExpr Option)
    : StructuredExpr(At, IrValueType.Bool);
// Closed tagged equality: compare declared Option<int> tags before active payloads.
// Neither a None payload nor an untyped scalar may influence the result.
public sealed record StructuredOptionEqual(int At, StructuredExpr LeftOption,
    StructuredExpr RightOption, bool Negated)
    : StructuredExpr(At, IrValueType.Bool);
public sealed record StructuredOptionOr(int At, StructuredExpr Option, StructuredExpr Fallback)
    : StructuredExpr(At, IrValueType.I64);
public sealed record StructuredRead(int At, string Name, IrValueType ValueType)
    : StructuredExpr(At, ValueType);
public sealed record StructuredNegate(int At, StructuredExpr Value)
    : StructuredExpr(At, IrValueType.I64);
internal sealed record StructuredCheckedI32(int At, StructuredExpr Value)
    : StructuredExpr(At, IrValueType.I64);
internal sealed record StructuredCheckRefinement(int At, StructuredExpr Value, long Minimum, long Maximum)
    : StructuredExpr(At, IrValueType.I64);
public sealed record StructuredConditional(int At, StructuredExpr Test,
    StructuredExpr WhenTrue, StructuredExpr WhenFalse, IrValueType ResultType)
    : StructuredExpr(At, ResultType);
// First typed call milestone: statically resolved, expression-only helpers.
// Calls are expanded into verified SSA before emitting any CIL.
public sealed record StructuredCall(int At, string Name,
    IReadOnlyList<StructuredExpr> Arguments, IrValueType ResultType)
    : StructuredExpr(At, ResultType);
// Closed static host method; no runtime alias or receiver is represented.
public sealed record StructuredDotnetMathAbs(int At, StructuredExpr Argument)
    : StructuredExpr(At, IrValueType.I64);
public sealed record StructuredDotnetMathBinary(int At, bool IsMin, StructuredExpr Left, StructuredExpr Right)
    : StructuredExpr(At, IrValueType.I64);
public sealed record StructuredParameter(string Name, IrValueType Type);
public sealed record StructuredFunction(string Name,
    IReadOnlyList<StructuredParameter> Parameters, IrValueType ResultType,
    StructuredExpr? ReturnValue, IReadOnlyList<StructuredStmt> Body);
public enum StructuredOperator { Add, Subtract, Multiply, EqualI64, LessThanI64, GreaterThanI64, NotEqualI64,
    LessThanOrEqualI64, GreaterThanOrEqualI64,
    EqualBool, NotEqualBool, LogicalAnd, LogicalOr, LogicalXor,
    // atto-spec bitwise-and-stream-operators-v1: <<<, >>> and infix ashr.
    ShiftLeft, ShiftRightLogical, ShiftRightArithmetic, DivideQuantity,
    Divide, EqualGuestError, NotEqualGuestError, EqualGuestText, NotEqualGuestText, Remainder, Modulo, BitXor, BitAnd, ConcatGuestText, BitOr }
public sealed record StructuredBinary(int At, StructuredOperator Operator,
    StructuredExpr Left, StructuredExpr Right, IrValueType ResultType)
    : StructuredExpr(At, ResultType);
public abstract record StructuredStmt(int Offset);
// Compile-time const, single-assignment val, and mutable let are distinct
// source bindings; the experimental structured AST preserves that distinction.
public enum StructuredBindingKind { Let, Val, Const, Readonly }
public enum StructuredLocalTypeKind { Struct, Record }
public sealed record StructuredLocalField(string Name, IrValueType Type);
public sealed record StructuredLocalTypeDecl(int At, string Name,
    StructuredLocalTypeKind Kind, IReadOnlyList<StructuredLocalField> Fields)
    : StructuredStmt(At);
public sealed record StructuredLet(int At, string Name, IrValueType ValueType,
    StructuredExpr Initializer, StructuredBindingKind Kind = StructuredBindingKind.Let)
    : StructuredStmt(At);
// Immutable runtime-valued aggregate field snapshots. All field expressions
// execute in lexical order, even when later spread/explicit fields override.
// Each private SSA place is opaque to source syntax and never escapes a row.
public sealed record StructuredAggregateScalarWrite(string Place,
    IrValueType Type, StructuredExpr Value);
public sealed record StructuredAggregateRuntimeLet(int At,
    IReadOnlyList<StructuredAggregateScalarWrite> Writes)
    : StructuredStmt(At);
public sealed record StructuredSet(int At, string Name, StructuredExpr Value)
    : StructuredStmt(At);
public sealed record StructuredReturn(int At, StructuredExpr Value) : StructuredStmt(At);
// First typed guest-error slice. The catch binding is intentionally opaque;
// only the source-level nominal is-type test is represented. CLR exception
// identity remains an internal CIL implementation detail.
public sealed record StructuredOverflowCatchReturn(
    int At, StructuredExpr Protected, string? TypeTest,
    long MatchValue, long? FallbackValue) : StructuredStmt(At);
// Explicit return; and compiler-inserted void fallthrough share a terminator.
public sealed record StructuredReturnVoid(int At) : StructuredStmt(At);
// A call of a void function or method, which can only stand alone.
public sealed record StructuredCallVoid(int At, StructuredCall Call) : StructuredStmt(At);
public sealed record StructuredIf(int At, StructuredExpr Condition,
    IReadOnlyList<StructuredStmt> Then, IReadOnlyList<StructuredStmt>? Else)
    : StructuredStmt(At);
public sealed record StructuredWhile(int At, StructuredExpr Condition,
    IReadOnlyList<StructuredStmt> Body, StructuredStmt? Initializer = null,
    StructuredSet? Update = null) : StructuredStmt(At);
// Lexical loop transfers share the same typed CFG/SSA environment.
public sealed record StructuredBreak(int At) : StructuredStmt(At);
public sealed record StructuredContinue(int At) : StructuredStmt(At);
public sealed record StructuredProgram(string Name, IReadOnlyList<StructuredStmt> Body,
    IReadOnlyDictionary<string, StructuredFunction>? Functions = null,
    IReadOnlyList<string>? FunctionOrder = null)
{
    internal IReadOnlyList<VerifiedProtocol> Protocols { get; init; } = Array.Empty<VerifiedProtocol>();
    internal IReadOnlyList<VerifiedProtocolActor> ProtocolActors { get; init; } = Array.Empty<VerifiedProtocolActor>();
}

/// <summary>
/// Narrow checked parser for a single int-returning main, initialized locals,
/// assignments, if/else, while and returns. No CIL or runtime execution.
/// </summary>
public static partial class OresStructuredParser
{
    /// <summary>A variable gets a new value only with `set a &lt;- b`.</summary>
    internal static string AssignNeedsArrow(string name) =>
        $"E_ASSIGN_NEEDS_ARROW: write `set {name} <- value` to give a variable a new value";

    private const int MaxChars = 1_048_576;
    private const int MaxTokens = 100_000;
    private const int MaxStatements = 16_384;
    private const int MaxDepth = 128;
    private const int MaxIdentifier = 128;
    private const int MaxHelpers = 64;
    private const int MaxParameters = 16;
    private const int MaxLocalTypeFields = 64;

    // Structured CFG/CIL has no typed macro splice semantics yet. Its source
    // and import discovery must fail closed rather than dropping definitions
    // or mistaking name!(...) for a normal function call.
    private static void RejectUnsupportedMacros(IReadOnlyList<Token> tokens)
    {
        for (int i = 0; i < tokens.Count; i++)
        {
            if (tokens[i].Text == "macro" && i > 0 &&
                (tokens[i - 1].Text is "define" or "pub"))
                throw new FormatException(
                    $"NET_STRUCTURED_MACRO_EXPANDER_REQUIRED: macro declarations require typed AST expansion before OresIR/CIL at offset {tokens[i].Offset}; runtime fallback is forbidden");
            if (tokens[i].Text == "!" && i + 1 < tokens.Count &&
                tokens[i + 1].Text == "(" && !IsPrefixBangPosition(tokens, i) &&
                !IsExplicitWrappedAssignment(tokens, i))
                throw new FormatException(
                    $"NET_STRUCTURED_MACRO_EXPANDER_REQUIRED: macro invocation requires typed AST expansion before OresIR/CIL at offset {tokens[i].Offset}; runtime fallback is forbidden");
        }
    }

    // Only the reserved explicit local assignment statement shape can bypass
    // the generic macro denial. The typed Reader still checks the entire
    // statement, target authority, expression, closing ')' and terminator.
    // In particular a call, member, nested value or arbitrary macro remains denied.
    private static bool IsExplicitWrappedAssignment(IReadOnlyList<Token> tokens, int bang)
    {
        if (bang < 2 || bang + 3 >= tokens.Count) return false;
        var verb = tokens[bang - 1];
        if (verb.Text != "set" || verb.Offset + verb.Text.Length != tokens[bang].Offset ||
            tokens[bang - 2].Text is not ("{" or ";") ||
            tokens[bang + 1].Text != "(" || tokens[bang + 3].Text != "=")
            return false;
        var name = tokens[bang + 2].Text;
        return name.Length is >= 1 and <= MaxIdentifier &&
            (Alpha(name[0]) || name[0] == '_') &&
            name.Skip(1).All(c => Alpha(c) || Digit(c) || c == '_');
    }

    // A parenthesized boolean operand is not a macro splice. Permit only
    // expression-prefix positions whose previous token cannot be a callee.
    // Identifier/number/member spellings followed by ! (even with trivia)
    // retain the original fail-closed macro diagnostic.
    private static bool IsPrefixBangPosition(IReadOnlyList<Token> tokens, int at)
    {
        if (at == 0) return true;
        var before = tokens[at - 1];
        if (before.Text is "(" or "=" or "," or ":" or "?" or "{" or ";" or
            "^" or "->" or "&&" or "||" or "^^" or "==" or "!=" or "!eq" or
            "<" or ">" or "<=" or ">=" or "!" or "+" or "-" or "*" or "/")
            return true;
        // Do not treat contiguous reserved-name macro-like forms such as
        // return!(...) as keyword followed by a prefix expression.
        return before.Offset + before.Text.Length < tokens[at].Offset &&
            before.Text is ("return" or "guard" or "when" or "if" or "ifnot" or
                "unless" or "then" or "else" or "and" or "or" or "xor" or "eq" or "neq");
    }

    // `...source` directly inside `infer struct|record { }` or `= record { }` is the
    // closed aggregate spread, lowered as single-evaluation scalar row writes.
    // Every other spread keeps the tuple-v2 fail-closed diagnostic.
    private static bool InClosedAggregateInitializer(IReadOnlyList<Token> tokens, int at)
    {
        int depth = 0;
        for (int j = at - 1; j >= 0; j--)
        {
            string t = tokens[j].Text;
            if (t == "}") depth++;
            else if (t == ";" && depth == 0) return false;
            else if (t == "{")
            {
                if (depth > 0) { depth--; continue; }
                if (j >= 2 && tokens[j - 1].Text is ("struct" or "record") &&
                    tokens[j - 2].Text is ("infer" or "=")) return true;
                // Only the exact local const Record initializer prefix may
                // admit a spread through this lexical preflight. The Reader
                // still checks the operand, shape, collisions and constness.
                int eq = j - 1;
                if (eq >= 0 && tokens[eq].Text == "infer") eq--;
                if (eq < 2 || tokens[eq].Text != "=") return false;
                int kind = eq - 2;
                if (tokens[kind].Text == "const") return true;
                if (tokens[kind].Text == "Record")
                    return kind >= 1 && tokens[kind - 1].Text == "const";
                if (tokens[kind].Text != ">") return false;
                int open = kind - 2;
                if (open >= 0 && tokens[open].Text == "infer") open--;
                return open >= 2 && tokens[open].Text == "<" &&
                    tokens[open - 1].Text == "Record" && tokens[open - 2].Text == "const";
            }
        }
        return false;
    }

    private static void RejectUnsupportedMutableSharing(IReadOnlyList<Token> tokens)
    {
        for (int i = 0; i + 2 < tokens.Count; i++)
        {
            if (tokens[i].Text == "rt" && tokens[i + 1].Text == "mut" &&
                tokens[i + 2].Text == "share")
                throw MutableShareAdmission.Unsupported(tokens[i].Offset);
        }
    }

    public static StructuredProgram Parse(string source)
        => ParseCore(source, null).Program;

    public static StructuredProgram Parse(string source, DotnetHostImportPolicy policy)
        => ParseCore(source, null, hostPolicy: policy).Program;

    // Explicit conditional-only strict source profile. Ordinary production and
    // migration entry points retain their existing admitted syntax.
    public static StructuredProgram ParseStrictConditionals(string source)
        => ParseCore(source, null, strictConditionals: true).Program;

    internal static StructuredProgram ParseProduction(string source, bool allowDeferredStdout = false)
        => ParseCore(source, null, productionGuard: true, allowDeferredStdout: allowDeferredStdout).Program;

    internal static bool HasGuardToken(string source)
        => HasStructuredFeatureToken(source, guardOnly: true);

    internal static bool HasStructuredFeatureToken(string source, bool guardOnly = false)
    {
        if (guardOnly && !source.Contains("guard", StringComparison.Ordinal)) return false;
        var lexer = new Lexer(source, moduleMode: false);
        try
        {
            string previous = "", beforePrevious = "";
            bool inOrdinaryReturn = false;
            int braceDepth = 0, topLevelFunctions = 0;
            while (lexer.Read() is { Text.Length: > 0 } token)
            {
                if (token.Text == "guard") return true;
                if (guardOnly) continue;
                // A closed multi-function source needs the verified CFG method
                // table even when its bodies contain only scalar expressions.
                // The lexer excludes comments and the full parser remains the
                // admission authority; never route by a substring in a body.
                if (token.Text == "{") braceDepth++;
                else if (token.Text == "}") braceDepth--;
                else if (braceDepth == 0 && token.Text == "fnc" && ++topLevelFunctions == 2)
                    return true;
                if (token.Text is "^?" or "return?" or "^?=" or "return?=" or "begin") return true;
                // An ordinary return with a ternary must also take the checked CFG
                // route. Do not classify optional type punctuation outside returns.
                if (token.Text is ";" or "{" or "}") inOrdinaryReturn = false;
                if (token.Text is "return" or "^") inOrdinaryReturn = true;
                else if (inOrdinaryReturn && token.Text == "?") return true;
                if (token.Text is "/" or "Array" or "Option" or "Some" or "None" or "Result" or "trap" or "trap!" or "throw" or "throw!" or
                    "panic" or "panic!" or "raise" or "raise!" or "match" or "if" or "ifnot" or "unless" or "while" ||
                    (previous == "sync" && token.Text == "task") ||
                    (beforePrevious == "fnc" && token.Text == "<") ||
                    (beforePrevious == "Integer" && previous == "." && token.Text is "rem" or "mod" or "div_trunc"))
                    return true;
                beforePrevious = previous;
                previous = token.Text;
            }
        }
        catch (FormatException)
        {
            // An input outside the CFG lexer before any matching token belongs
            // to the ordinary frontend and its existing diagnostics.
        }
        return false;
    }

    internal static StructuredLinkedUnit ParseLinked(string source, LinkedModuleContext linking)
        => ParseCore(source, linking);

    internal static IReadOnlyList<SourceImport> ReadLinkedImports(string source,
        bool compilerOwnedCoreNamespace = false)
    {
        var reader = new Reader(LexLinked(source), allowCoreNamespace: compilerOwnedCoreNamespace);
        return reader.ReadImports();
    }

    internal static IReadOnlyList<SourceImport> ReadPackageLinkedImports(string source, string expectedNamespace)
    {
        var reader = new Reader(LexLinked(source), expectedPackageNamespace: expectedNamespace);
        return reader.ReadImports();
    }

    // The nominal frontend parses the complete declaration bodies itself.
    // Authenticate the header before probing imports without routing body
    // tokens through the scalar-only ownership admission gate.
    internal static IReadOnlyList<SourceImport> ReadNominalImportHeader(string source,
        string? expectedNamespace, bool compilerOwnedCoreNamespace)
    {
        ValidateSourceInput(source);
        var lexer = new Lexer(source, moduleMode: true, attachedStructTarget: true, ownedNominal: true);
        var header = new List<Token>();
        Token current = lexer.Read();
        if (current.Text == "namespace" && expectedNamespace is null)
            throw new FormatException("E_PACKAGE_NAMESPACE: namespace header requires a declared package namespace");
        if (current.Text is "namespace" or "use")
            ReadHeaderDeclaration();
        while (current.Text == "import")
            ReadHeaderDeclaration();
        header.Add(new Token("", current.Offset));
        return new Reader(header, expectedPackageNamespace: expectedNamespace,
            allowCoreNamespace: compilerOwnedCoreNamespace,
            allowNominalNamedNamespace: !compilerOwnedCoreNamespace).ReadImports();

        void ReadHeaderDeclaration()
        {
            while (current.Text != ";")
            {
                if (current.Text.Length == 0 || header.Count >= MaxTokens)
                    throw new FormatException("Unterminated or over-budget import header");
                header.Add(current);
                current = lexer.Read();
            }
            header.Add(current);
            current = lexer.Read();
        }
    }

    // Import discovery must enforce the same byte, NUL and UTF-16 admission
    // as full parsing BEFORE it can resolve or probe another module.
    private static void ValidateSourceInput(string source)
    {
        ArgumentNullException.ThrowIfNull(source);
        if (source.Length > MaxChars)
            throw new FormatException("Source exceeds 1 MiB parser limit");
        for (int i = 0; i < source.Length; i++)
        {
            if (source[i] == '\0')
                throw new FormatException($"Source contains NUL at offset {i}");
            // Import discovery and structured parser must share the same raw-source rule.
            if (source[i] == (char)0x001b || source[i] == (char)0x007f)
                throw new FormatException($"Source contains terminal control at offset {i}");
            if (source[i] is '\u061c' or '\u200e' or '\u200f' or
                >= '\u202a' and <= '\u202e' or >= '\u2066' and <= '\u2069')
                throw new FormatException($"Source contains bidirectional Unicode control at offset {i}");
            if (char.IsHighSurrogate(source[i]))
            {
                if (++i >= source.Length || !char.IsLowSurrogate(source[i]))
                    throw new FormatException($"Invalid UTF-16 at offset {i - 1}");
            }
            else if (char.IsLowSurrogate(source[i]))
                throw new FormatException($"Invalid UTF-16 at offset {i}");
        }
        // Public parser callers supply UTF-16 strings; the source budget is
        // UTF-8 bytes, matching the disk/CLI boundary, not code-unit count.
        if (System.Text.Encoding.UTF8.GetByteCount(source) > 1_048_576)
            throw new FormatException("Source exceeds 1 MiB UTF-8 parser limit");
    }

    private static List<Token> LexLinked(string source)
    {
        ValidateSourceInput(source);
        var lexer = new Lexer(source, true);
        var tokens = new List<Token>();
        do
        {
            var token = lexer.Read();
            SingletonAdmission.Check(token.Text, token.Offset, back => back <= tokens.Count ? tokens[^back].Text : "");
            tokens.Add(token);
            if (tokens.Count > MaxTokens) throw new FormatException("Structured token budget exceeded");
        } while (tokens[^1].Text.Length != 0);
        RejectActorPipe(tokens); // before any module graph/import resolution
        RejectUnsupportedMutableSharing(tokens);
        RejectUnsupportedMacros(tokens);
        return tokens;
    }

    private static void RejectActorPipe(List<Token> tokens)
    {
        for (int i = 0; i + 1 < tokens.Count; i++)
        {
            if (ActorPipeAdmission.IsReservedForm(
                i > 2 ? tokens[i - 3].Text : "",
                i > 1 ? tokens[i - 2].Text : "",
                i > 0 ? tokens[i - 1].Text : "",
                tokens[i].Text, tokens[i + 1].Text))
                throw ActorPipeAdmission.Unsupported(tokens[i].Offset, tokens[i].Text);
        }
    }

    internal static IReadOnlyList<StaticImportGraph.Export> ParseFrozenExports(FrozenImportSnapshot snapshot, string expectedNamespace)
    {
        var inventory = new List<StaticImportGraph.Export>();
        _ = ParseCore(snapshot.ProviderSource(expectedNamespace), null, expectedNamespace, inventory);
        return inventory.AsReadOnly();
    }

    // Reuse the exact structured parser over the original immutable bytes.
    // A checked provider is not yet an executable module until CFG verification.
    internal static StructuredProgram ParseFrozenProvider(FrozenImportSnapshot snapshot, string expectedNamespace, string methodPrefix = "")
        => ParseCore(snapshot.ProviderSource(expectedNamespace), null, expectedNamespace,
            new List<StaticImportGraph.Export>(), methodPrefix).Program;

    private static StructuredLinkedUnit ParseCore(string source, LinkedModuleContext? linking,
        string? frozenNamespace = null, List<StaticImportGraph.Export>? frozenExports = null,
        string frozenMethodPrefix = "", Func<string,string,StructuredFunction>? frozenResolve = null,
        bool productionGuard = false,
        Func<string,string,Func<string,StructuredFunction>>? frozenNamespaceResolve = null,
        bool strictConditionals = false, bool allowDeferredStdout = false,
        DotnetHostImportPolicy? hostPolicy = null)
    {
        ValidateSourceInput(source);
        ActorPubSubSourceAdmission.RejectUnsupported(source);
        // No structural match lowering or readonly shape metadata in scalar CIL yet.
        StructuralShapeAdmission.RejectUnsupportedPatterns(source, allowCompileTimeRows: true);
        var lexer = new Lexer(source, linking is not null || frozenNamespace is not null,
            allowStaticTupleProjection: linking is null && frozenNamespace is null,
            allowDotnetImport: linking is null && frozenNamespace is null && hostPolicy?.AllowsMathI64 == true);
        var tokens = new List<Token>();
        // Distinguish a forbidden local nominal declaration from an
        // unsupported top-level class/actor before either reaches lowering.
        int braceDepth = 0;
        int firstNominalOffset = -1;
        // Methods declared outside classes that have no fields; null until a declaration asks.
        HashSet<string>? receiverClasses = null;
        bool AdmitsReceiverMethods() => (receiverClasses ??= linking is null && frozenNamespace is null &&
            !productionGuard ? ReadReceiverMethodClasses(source) : []).Count != 0;
        while (true)
        {
            var token = lexer.Read();
            SingletonAdmission.Check(token.Text, token.Offset, back => back <= tokens.Count ? tokens[^back].Text : "");
            // Protocol declarations are not executable in the shipping NativeAOT scalar profile.
            // Recognize tokens, never comments or quoted source. Reject before body lowering.
            if (token.Text == "protocol" && tokens.Count > 0 &&
                (tokens[^1].Text == "define" ||
                 (tokens[^1].Text == "pub" && tokens.Count > 1 && tokens[^2].Text == "define")))
                throw new UnarySessionPreflight(() => lexer.Read().Text, token.Offset).Denial();
            // Probe only direct top-level nominal struct declaration headers.
            // Expression-level with retains its original lexical gate.
            if (braceDepth == 0 && token.Text == "struct" && tokens.Count >= 3 &&
                tokens[^3].Text == "type" && IsSimpleNominalWord(tokens[^2].Text) &&
                tokens[^1].Text == "=")
                RejectAttachedStructTarget(source, token.Offset, tokens[^2].Text);
            if (braceDepth == 0 && token.Text == "{" && tokens.Count >= 3 &&
                tokens[^3].Text == "define" && tokens[^2].Text == "struct" &&
                IsSimpleNominalWord(tokens[^1].Text))
                RejectAttachedStructTarget(source, token.Offset, tokens[^1].Text, startAtBrace: true);
            // Comments and trivia are already stripped by this Lexer. Deny
            // namespace member access until ETS/pg isolation, ownership,
            // generational table handles and mailbox ingress exist in Native AOT.
            if (token.Text == "." && tokens.Count > 0 &&
                (tokens[^1].Text is "ets" or "pg"))
                throw new FormatException(
                    $"ETS/pg guest APIs require authenticated isolate, table and actor-mailbox lowering (unsupported .NET bootstrap) at offset {token.Offset}");
            // Durable M0 is metadata-only in the Java compiler. Never let
            // activity/workflow declarations silently reach scalar CIL lowering
            // before a typed history manifest, replay ABI and ownership gate exist.
            // Tokens are already comment/string-aware; do not regex raw source.
            if ((token.Text is "activity" or "workflow") && tokens.Count > 0 &&
                (tokens[^1].Text == "define" ||
                 (tokens[^1].Text == "pub" && tokens.Count > 1 &&
                  tokens[^2].Text == "define")))
                throw new FormatException(
                    $"DURABLE_M0_BACKEND_UNSUPPORTED: .NET durable {token.Text} requires versioned manifest and replay lowering at offset {token.Offset}");
            // The scalar bootstrap does not have class/actor dispatch or
            // ownership-aware lexical closures. Refuse these at source admission
            // with a stable capability diagnostic, not an accidental parse error.
            // Structured CFG, module linking and NativeAOT have no nominal
            // ModelGraph lowering. Reject before any source can reach SSA/CIL.
            // Match contextual declaration modifiers, never an ordinary
            // parameter or source comment containing the word "model".
            if (token.Text == "model" && tokens.Count > 0 &&
                (tokens[^1].Text == "define" ||
                 (tokens[^1].Text == "pub" && tokens.Count > 1 &&
                  tokens[^2].Text == "define")))
                throw new FormatException(
                    $"MODEL_LOWERING_UNSUPPORTED: .NET structured frontend requires typed nominal ModelGraph lowering at offset {token.Offset}");
            if (token.Text == "abstract" && tokens.Count > 0 &&
                (tokens[^1].Text == "define" ||
                 (tokens[^1].Text == "pub" && tokens.Count > 1 &&
                  tokens[^2].Text == "define")))
                throw new FormatException(
                    $"NET_PRIVATE_ABSTRACT_UNSUPPORTED: Private abstract class hooks require typed virtual dispatch and superclass-only invocation; inherited override authority and trusted actor-hook dispatch require typed lowering at offset {token.Offset}");
            if (token.Text == "inverted" && tokens.Count > 0 &&
                (tokens[^1].Text == "define" ||
                 (tokens[^1].Text == "pub" && tokens.Count > 1 &&
                  tokens[^2].Text == "define")))
            {
                // The structured scalar bootstrap cannot emit owner-backed
                // inverted rows. Look ahead with the actual lexer (which skips
                // comments) so an inverted STRUCT receives a stable diagnostic
                // instead of being misreported as an inverted CLASS.
                var invertedKind = lexer.Read();
                if (invertedKind.Text == "struct")
                    throw new FormatException(
                        $"Inverted struct requires checked value-row, one-level packed columns and ownership lowering in the .NET backend at offset {token.Offset}");
                // Only a class can receive the class-specific diagnostic.
                // A missing or unsupported kind is a malformed declaration,
                // not evidence that inverted class lowering was requested.
                if (invertedKind.Text != "class")
                    throw new FormatException(
                        $"Inverted declaration requires class or struct kind in the .NET backend at offset {invertedKind.Offset}");
                throw InvertedClassNativeAotAdmission.Unsupported(token.Offset);
            }
            // A supervisor is a distinct compiler-owned CONTROL authority,
            // not a class/actor or a scalar helper. Deny it before CFG/CIL
            // emission, including module-local and pub/define spellings.
            // Tokenization already excludes comments and string contents.
            if (token.Text == "supervisor" && tokens.Count > 0 &&
                (tokens[^1].Text == "define" ||
                 (tokens[^1].Text == "pub" && tokens.Count > 1 &&
                  tokens[^2].Text == "define")))
                throw new FormatException(
                    $"Source supervisors require typed Failure, owned CONTROL dispatch and Native AOT lowering; unsupported in .NET structured frontend at offset {token.Offset}");
            // Recognize actor declarations through all supported prefixes:
            // "define pub/shared/untrusted/serial http actor", "define isoactor",
            // and the legacy "shared actor". Until actor method slots, actor
            // inheritance and sealed state exist in CIL, do not allow a
            // modifier spelling to slip past the explicit capability gate.
            bool actorNominal = token.Text is "actor" or "isoactor";
            bool nominalStart = token.Text == "class" || actorNominal;
            int prefix = tokens.Count - 1;
            while (prefix >= 0 && tokens[prefix].Text is
                   ("pub" or "private" or "shared" or "untrusted" or
                    "serial" or "http" or "tcp" or "websocket" or
                    "unary" or "stream" or "abstract" or "transform" or "pipe"))
                prefix--;
            bool prefixedDefinition = prefix >= 0 && tokens[prefix].Text == "define";
            bool legacyActorPrefix = actorNominal &&
                (token.Text == "isoactor" ||
                 (tokens.Count > 0 && tokens[^1].Text is "shared" or "untrusted"));
            bool bareTopLevelActor = actorNominal && braceDepth == 0 &&
                (tokens.Count == 0 || tokens[^1].Text is "}" or "end" or ";" or "fnc" or "routine");
            if (nominalStart && (prefixedDefinition || legacyActorPrefix || bareTopLevelActor))
            {
                if (braceDepth > 0)
                    throw new FormatException(
                        $"Local class/actor declarations are not permitted at offset {token.Offset}");
                if (firstNominalOffset < 0) firstNominalOffset = token.Offset;
            }
            if (token.Text is "lex" or "nlex")
            {
                int after = token.Offset + token.Text.Length;
                while (after < source.Length && char.IsWhiteSpace(source[after])) after++;
                if (after < source.Length &&
                    (source[after] == '[' || source[after] == '|' ||
                     (token.Text == "nlex" && source[after] == '(')))
                    throw new FormatException(
                        $"Lexical captures require checked closure lowering at offset {token.Offset}");
            }
            tokens.Add(token);
            // Multiple actor forward signatures and file namespace headers
            // require an actual nominal actor linker and NativeAOT CIL actor
            // lowering. Detect at the token boundary, before later syntax is
            // mistaken for an executable scalar helper.
            int i = tokens.Count - 1;
            if ((token.Text is "actor" or "isoactor") &&
                i > 0 &&
                (tokens[i - 1].Text == "declare" ||
                 (i > 1 && tokens[i - 1].Text == "pub" &&
                  tokens[i - 2].Text == "declare")))
                throw new FormatException(
                    $"ACTOR_FORWARD_NATIVEAOT_UNSUPPORTED: actor forward requires nominal actor identity, ownership and executable CIL lowering at offset {token.Offset}");
            if (token.Text == "namespace" && i > 0 && tokens[i - 1].Text == "use" &&
                frozenNamespace is null && !(linking is not null &&
                  linking.UnitIdentity.StartsWith("@atto.core/", StringComparison.Ordinal)))
                throw new FormatException(
                    $"NAMESPACE_RUNTIME_NATIVEAOT_UNSUPPORTED: file namespace requires authenticated compiler-owned Core source or verified package linker at offset {token.Offset}");
            // Reject as soon as the typed receiver header completes: later
            // body syntax may be outside this limited scalar lexer entirely.
            // Waiting for EOF could report an unrelated invalid character
            // before the missing NativeAOT method capability.
            int receiverAt = tokens.Count - 1;
            if (token.Text == ":" &&
                ((receiverAt >= 3 &&
                  tokens[receiverAt - 1].Text == "self" &&
                  tokens[receiverAt - 2].Text == "(" &&
                  tokens[receiverAt - 3].Text == "mtd") ||
                 (receiverAt >= 4 &&
                  tokens[receiverAt - 1].Text == "self" &&
                  tokens[receiverAt - 2].Text == "mut" &&
                  tokens[receiverAt - 3].Text == "(" &&
                  tokens[receiverAt - 4].Text == "mtd")))
            {
                int methodIndex = tokens[receiverAt - 2].Text == "("
                    ? receiverAt - 3 : receiverAt - 4;
                if (methodIndex == 0 ||
                    (tokens[methodIndex - 1].Text != "fnc" &&
                     tokens[methodIndex - 1].Text != "routine"))
                    if (methodIndex != receiverAt - 3 || !AdmitsReceiverMethods()) throw new FormatException(
                        $"MTD_RECEIVER_NATIVEAOT_UNSUPPORTED: typed receiver methods need nominal class slots, borrow checking and CIL lowering at offset {tokens[methodIndex].Offset}");
            }
            // Canonical type-first mtd (Foo self) and (Foo mut self)
            // cannot enter this scalar-only NativeAOT lowering path.
            if (token.Text == ")" &&
                ((receiverAt >= 4 &&
                  tokens[receiverAt - 1].Text == "self" &&
                  tokens[receiverAt - 3].Text == "(" &&
                  tokens[receiverAt - 4].Text == "mtd") ||
                 (receiverAt >= 5 &&
                  tokens[receiverAt - 1].Text == "self" &&
                  tokens[receiverAt - 2].Text == "mut" &&
                  tokens[receiverAt - 4].Text == "(" &&
                  tokens[receiverAt - 5].Text == "mtd")))
            {
                int methodIndex = tokens[receiverAt - 2].Text == "mut"
                    ? receiverAt - 5 : receiverAt - 4;
                if (methodIndex == 0 ||
                    (tokens[methodIndex - 1].Text != "fnc" &&
                     tokens[methodIndex - 1].Text != "routine"))
                    if (methodIndex != receiverAt - 4 || !AdmitsReceiverMethods()) throw new FormatException(
                        $"MTD_RECEIVER_NATIVEAOT_UNSUPPORTED: typed receiver methods need nominal actor/class slots, ownership and CIL lowering at offset {tokens[methodIndex].Offset}");
            }
            if (token.Text == "{") braceDepth++;
            else if (token.Text == "}" && braceDepth > 0) braceDepth--;
            if (tokens.Count > MaxTokens)
                throw new FormatException("Structured token budget exceeded");
            if (token.Text.Length == 0) break;
        }
        // An HTTP actor is not a scalar function or a generic mailbox actor.
        // The Kestrel NativeAOT *host* transport is not evidence that this
        // structured compiler can lower source HTTP actor dispatch or 3x4
        // request/message lifetimes. Detect actual lexer tokens, not comments.
        for (int i = 0; i + 1 < tokens.Count; i++)
        {
            int j = i;
            if (tokens[j].Text == "pub" && tokens[j + 1].Text == "define") j++;
            if (tokens[j].Text != "define") continue;
            j++;
            bool hasHttpTransport = false;
            while (j < tokens.Count &&
                   tokens[j].Text is "pub" or "private" or "shared" or "untrusted"
                       or "serial" or "http" or "tcp" or "websocket" or "ws"
                       or "stream" or "unary" or "abstract")
            {
                if (tokens[j].Text == "http") hasHttpTransport = true;
                j++;
            }
            if (hasHttpTransport && j < tokens.Count &&
                (tokens[j].Text is "actor" or "isoactor"))
                throw new FormatException(
                    $"HTTP_ACTOR_BACKEND_UNSUPPORTED: .NET source HTTP actor requires request/message lifetime admission, actor-state loans and physical shutdown lowering at offset {tokens[j].Offset}");
        }

        RejectActorPipe(tokens); // deny source graphs before CFG/CIL admission
        RejectUnsupportedMutableSharing(tokens);
        if (firstNominalOffset >= 0 && !AdmitsReceiverMethods())
        {
            RejectDuplicateNominalMethodSlots(tokens);
            // Duplicate declarations are diagnosed above, but valid source
            // remains unsupported until typed owner/borrow and CIL lowering.
            throw new FormatException(
                $"NET_NOMINAL_METHODS_UNSUPPORTED: Nominal class/actor methods require receiver-erased method slots, type/borrow checking and Native AOT CIL lowering; unsupported in .NET structured frontend at offset {firstNominalOffset}");
        }
        // Keep the existing standalone scalar and linked admission boundaries.
        // The inline-task profile may declare suspension permission, but still
        // cannot execute a suspension. Recognize the token pair, not trivia.
        bool inlineProfile = linking is null && frozenNamespace is null && Enumerable.Range(0, tokens.Count - 1)
            .Any(i => tokens[i].Text == "sync" && tokens[i + 1].Text == "task");
        for (int i = 0; i + 1 < tokens.Count; i++)
        {
            // No protected state heap or virtual actor activation exists in
            // the structured Native AOT compiler. Recognize the two-word
            // declaration head after either visibility spelling, not merely
            // the following generic "expected fnc" parse error.
            if (tokens[i].Text == "define" ||
                (tokens[i].Text == "pub" && tokens[i + 1].Text == "define"))
            {
                int j = tokens[i].Text == "define" ? i + 1 : i + 2;
                if (j < tokens.Count && tokens[j].Text == "pub") j++;
                if (j + 1 < tokens.Count &&
                    tokens[j].Text == "state" && tokens[j + 1].Text == "container")
                    throw new FormatException(
                        $"STATE_CONTAINER_BACKEND_UNSUPPORTED: protected heap region and critical guard lowering required at offset {tokens[j].Offset}");
                if (j + 1 < tokens.Count &&
                    tokens[j].Text == "virtual" && tokens[j + 1].Text == "actor")
                    throw new FormatException(
                        $"VIRTUAL_ACTOR_BACKEND_UNSUPPORTED: logical key and activation fencing required at offset {tokens[j].Offset}");
            }
            // The separately exposed check-structured / compile-structured
            // pipeline must not bypass the shipping scalar concurrency gate.
            // This lexer has already removed comments, so no raw regex scan.
            string word = tokens[i].Text;
            string next = tokens[i + 1].Text;
            // Frozen package providers retain the prior closed scalar boundary.
            // Standalone task/guard/match support is not an imported ABI grant.
            if (frozenNamespace is not null && word == "suspends")
                throw new FormatException($"E_SUSPENDS_UNSUPPORTED: frozen provider requires closed scalar lowering at offset {tokens[i].Offset}");
            if (frozenNamespace is not null && word is ("guard" or "match" or "^?" or "return?" or "^?=" or "return?="))
                throw new FormatException($"E_UNSUPPORTED: frozen provider requires closed scalar lowering at offset {tokens[i].Offset}");
            // Compiler-owned lexical recognition: the Java/LLVM canonical
            // telemetry scope must not accidentally become an ordinary scalar
            // local or inert call. The current .NET CIL path has neither an
            // exception-region cleanup protocol nor a typed suspendable frame.
            // Lexed tokens, not raw-source regex: comments cannot authorize it.
            if (word == "using" && next == "telemetry" && i + 4 < tokens.Count &&
                tokens[i + 2].Text == "." && tokens[i + 3].Text == "span" &&
                tokens[i + 4].Text == "(")
                throw new FormatException(
                    $"E_TELEMETRY_SCOPE_UNSUPPORTED: .NET NativeAOT requires compiler-owned begin/end, lexical cleanup and suspension-safe scope lowering at offset {tokens[i].Offset}");
            if (word == "async" && next == "fnc")
                throw new FormatException(
                    $"E_CALLABLE_MODIFIERS: async fnc is removed; use suspends at offset {tokens[i].Offset}");
            if ((word == "critical" && next == "suspends") ||
                (word == "suspends" && next == "critical"))
                throw new FormatException(
                    $"E_CALLABLE_MODIFIERS: critical suspends fnc is forbidden at offset {tokens[i].Offset}");
            if (word == "critical")
                throw new FormatException(
                    $"E_CRITICAL_UNSUPPORTED: structured CIL has no authenticated guard owner or FIFO continuation lowering at offset {tokens[i].Offset}");
            bool permittedMarker = inlineProfile && word == "suspends" &&
                next is ("fnc" or "routine");
            // The structured scalar parser can prove an immediate i64 await
            // outside inline tasks. Never relax frozen-provider or std.await
            // admission, and never infer a suspension from this lexical gate.
            bool immediateAwaitCandidate = word == "await" &&
                frozenNamespace is null && (i == 0 || tokens[i - 1].Text != ".") &&
                !IsInsideInlineTask(tokens, i);
            if ((word is "suspends" or "await") && !permittedMarker && !immediateAwaitCandidate)
            {
                string diagnostic = word == "await" && IsInsideInlineTask(tokens, i)
                    ? "E_SYNC_TASK_SUSPEND: this suspension lacks a same-thread continuation"
                    : "E_SUSPENDS_UNSUPPORTED: structured CIL lacks typed suspension/continuation lowering";
                throw new FormatException($"{diagnostic} at offset {tokens[i].Offset}");
            }
            if (tokens[i].Text == "select" &&
                StaticSelectAdmission.IsStaticSelectFollower(tokens[i + 1].Text))
                throw StaticSelectAdmission.Unsupported(tokens[i].Offset);
            // The structured/CIL CFG backend has no value-typed collection
            // IR yet. The separate scalar OresParser admits only immediate,
            // pure literal Tuple.of(...)[const] projections. Do not silently
            // reinterpret an owning aggregate as an i64 helper invocation.
            // Exception: fixed Array<int> literals have verified value-typed CFG/CIL
            // lowering (val-only, i64 elements, Option<int> checked get).
            if (i + 2 < tokens.Count && tokens[i + 1].Text == "." &&
                tokens[i + 2].Text == "of" &&
                tokens[i].Text is "Tuple" or "Map" or "List" or
                    "Vector" or "Set" or "Entry" or "Pair" or "Record")
            {
                bool localPair = tokens[i].Text == "Pair" && linking is null &&
                    frozenNamespace is null && i >= 3 && i + 3 < tokens.Count &&
                    tokens[i - 3].Text == "const" &&
                    PortableUnicodeIdentifier.IsName(tokens[i - 2].Text) &&
                    tokens[i - 1].Text == "=" && tokens[i + 3].Text == "(";
                if (!localPair) throw new FormatException(
                    $"E_COLLECTION_FACTORY_UNSUPPORTED: {tokens[i].Text}.of requires typed product/collection CFG and NativeAOT CIL lowering at offset {tokens[i].Offset}");
            }
            if (tokens[i].Text == "~" && i + 1 < tokens.Count &&
                tokens[i + 1].Text is "tuple" or "map" or "array" or "list" or
                    "vector" or "set" or "entry" or "pair" or "record" or
                    "slice" or "fixed_array" or "fixed_list")
                throw new FormatException(
                    $"E_COLLECTION_FACTORY_REMOVED: ~{tokens[i + 1].Text} is removed; use Type.of(...), reserving ~ for structural typing at offset {tokens[i].Offset}");
            if ((tokens[i].Text is "tuple" or "structural") &&
                tokens[i + 1].Text == "(")
                throw new FormatException(
                    $"Tuple-v2 source requires typed tuple ownership/ABI lowering at offset {tokens[i].Offset}");
            if (i + 2 < tokens.Count && tokens[i].Text == "." &&
                tokens[i + 1].Text == "." && tokens[i + 2].Text == "." &&
                !InClosedAggregateInitializer(tokens, i))
                throw new FormatException(
                    $"Tuple-v2 explicit spread requires single-evaluation checked lowering at offset {tokens[i].Offset}");
        }
        RejectUnsupportedMacros(tokens);
        if (linking is null && frozenNamespace is null && !strictConditionals)
            tokens = ScheduleClosedScalarCallables(tokens);
        var reader = new Reader(tokens, linking, sourceText: source, productionGuard: productionGuard,
            strictConditionals: strictConditionals, allowDeferredStdout: allowDeferredStdout,
            receiverClasses: receiverClasses is { Count: > 0 } ? receiverClasses : null, hostPolicy: hostPolicy);
        if (frozenNamespace is not null)
            return reader.ReadFrozenNamespace(frozenNamespace, frozenExports!, frozenMethodPrefix, frozenResolve, frozenNamespaceResolve);
        return linking is null
            ? new StructuredLinkedUnit(reader.ReadProgram(), null, new Dictionary<string, StructuredFunction>())
            : reader.ReadLinkedUnit();
    }

    // Only the closed ordinary int callable profile is scheduled here.
    // All declarations and expressions are still checked by Reader. Keep
    // original tokens (including source offsets) and preserve the old path
    // for other syntax, already-ordered declarations and linked providers.
    private static List<Token> ScheduleClosedScalarCallables(List<Token> tokens)
    {
        var declarations = new List<(string Name, int Start, int Body, int End, int NameAt)>();
        int p = 0;
        bool Is(int i, string text) => i < tokens.Count && tokens[i].Text == text;
        bool Take(string text) { if (!Is(p, text)) return false; ++p; return true; }
        bool Identifier(int i)
        {
            if (i >= tokens.Count) return false;
            string name = tokens[i].Text;
            return name.Length is >= 1 and <= MaxIdentifier &&
                (Alpha(name[0]) || name[0] == '_') &&
                name.Skip(1).All(c => Alpha(c) || Digit(c) || c == '_');
        }
        while (!Is(p, ""))
        {
            if (declarations.Count >= MaxHelpers + 1) return tokens;
            int start = p;
            bool exposed = Take("pub");
            if (!Take("fnc") || !Identifier(p)) return tokens;
            int nameAt = p;
            string name = tokens[p++].Text;
            if (exposed && name != "main") return tokens;
            if (!Take("(")) return tokens;
            int arity = 0;
            if (!Take(")"))
            {
                while (true)
                {
                    if (++arity > MaxParameters || !Take("int") || !Identifier(p)) return tokens;
                    ++p;
                    if (Take(")")) break;
                    if (!Take(",")) return tokens;
                }
            }
            if (name == "main" && arity != 0) return tokens;
            if (!Take(":") || !Take("int") || !Take("{") || !Take("return")) return tokens;
            int body = p;
            while (!Is(p, ";"))
            {
                if (p >= tokens.Count) return tokens;
                string word = tokens[p].Text;
                // Restrict new admission to ordinary scalar expressions.
                if (!Identifier(p) && !word.All(Digit) &&
                    word is not ("(" or ")" or "+" or "-" or "*" or ",")) return tokens;
                if (word.Length == 0) return tokens;
                ++p;
            }
            if (p == body || !Take(";") || !Take("}")) return tokens;
            declarations.Add((name,start,body,p,nameAt));
        }
        if (declarations.Count < 2) return tokens;
        var byName = new Dictionary<string,int>(StringComparer.Ordinal);
        for (int i = 0; i < declarations.Count; ++i)
            if (!byName.TryAdd(declarations[i].Name,i))
                throw new FormatException($"Duplicate typed helper at offset {tokens[declarations[i].NameAt].Offset}");
        if (!byName.TryGetValue("main",out int main)) return tokens;
        var deps = declarations.Select(_ => new HashSet<int>()).ToArray();
        for (int i = 0; i < declarations.Count; ++i)
            for (int j = declarations[i].Body; j + 1 < declarations[i].End; ++j)
                if (Is(j+1,"(") && byName.TryGetValue(tokens[j].Text,out int d))
                {
                    if (d == main) throw new FormatException($"Entry is not a helper at offset {tokens[j].Offset}");
                    deps[i].Add(d);
                }
        var reachable = new HashSet<int>{main};
        var work = new Queue<int>(); work.Enqueue(main);
        while (work.Count != 0)
            foreach (int d in deps[work.Dequeue()])
                if (reachable.Add(d)) work.Enqueue(d);
        for (int i = main+1; i < declarations.Count; ++i)
            if (!reachable.Contains(i))
                throw new FormatException($"Unrelated trailing callable at offset {tokens[declarations[i].Start].Offset}");
        if (main == declarations.Count-1 && Enumerable.Range(0,declarations.Count).All(i => deps[i].All(d => d<i)))
            return tokens;
        var done = new HashSet<int>();
        var ordered = new List<Token>(tokens.Count);
        for (int count=0; count<declarations.Count-1; ++count)
        {
            int next = -1;
            for (int i=0;i<declarations.Count;++i)
                if (i!=main && !done.Contains(i) && deps[i].All(done.Contains) &&
                    (next<0 || StringComparer.Ordinal.Compare(declarations[i].Name,declarations[next].Name)<0))
                    next=i;
            if (next<0)
                throw new FormatException($"Recursive typed helper dependency at offset {tokens[declarations.First(d => d.Name != "main" && !done.Contains(byName[d.Name])).NameAt].Offset}");
            done.Add(next);
            var d=declarations[next];
            ordered.AddRange(tokens.GetRange(d.Start,d.End-d.Start));
        }
        var entry=declarations[main];
        ordered.AddRange(tokens.GetRange(entry.Start,entry.End-entry.Start));
        ordered.Add(tokens[^1]);
        if (ordered.Count != tokens.Count) throw new InvalidOperationException("Callable schedule lost tokens");
        return ordered;
    }

    // Inline tasks still reject await. Other immediate candidates must pass
    // the structured scalar parser's exact i64 type check.
    private static bool IsInsideInlineTask(IReadOnlyList<Token> tokens, int at)
    {
        int braces = 0;
        var taskBodies = new Stack<int>();
        int pendingBody = -1;
        for (int i = 0; i < at; i++)
        {
            if (tokens[i].Text == "sync" && i + 1 < at && tokens[i + 1].Text == "task")
            {
                int body = i + 2;
                if (body < at && tokens[body].Text == "<")
                {
                    int angles = 0;
                    do
                    {
                        if (tokens[body].Text == "<") angles++;
                        else if (tokens[body].Text == ">") angles--;
                        else if (tokens[body].Text is "{" or "}" or ";") break;
                        body++;
                    }
                    while (body < at && angles > 0);
                    if (angles != 0) continue;
                }
                if (body < at && tokens[body].Text == "{") pendingBody = body;
            }
            if (tokens[i].Text == "{")
            {
                braces++;
                if (i == pendingBody)
                {
                    taskBodies.Push(braces);
                    pendingBody = -1;
                }
            }
            else if (tokens[i].Text == "}")
            {
                if (taskBodies.Count != 0 && taskBodies.Peek() == braces)
                    taskBodies.Pop();
                braces--;
            }
        }
        return taskBodies.Count != 0;
    }

    // Syntax-only method-slot admission over tokens produced by the *same*
    // production lexer. This intentionally does not construct an executable
    // class AST or allow nominal source through to CIL. Ignore malformed or
    // richer declarations here: their ordinary capability gate stays closed.
    private static void RejectDuplicateNominalMethodSlots(IReadOnlyList<Token> tokens)
    {
        for (int i = 0; i + 3 < tokens.Count; i++)
        {
            if (tokens[i].Text != "define") continue;
            int head = i + 1;
            if (tokens[head].Text == "pub") head++;
            if (head + 3 >= tokens.Count ||
                tokens[head].Text is not ("class" or "actor") ||
                !IsSimpleNominalWord(tokens[head + 1].Text) ||
                tokens[head + 2].Text != "as") continue;
            string owner = tokens[head + 1].Text;
            var slots = new NominalReceiverMethodSlots();
            int member = head + 3;
            int examined = 0;
            while (member < tokens.Count && tokens[member].Text != "end")
            {
                if (++examined > MaxTokens)
                    throw new FormatException("Nominal method admission token budget exceeded");
                // A constructor or unsupported declaration may contain a
                // body. Never count calls inside that body as class methods.
                if (tokens[member].Text == "{")
                {
                    int braces = 1;
                    member++;
                    while (member < tokens.Count && braces > 0)
                    {
                        if (tokens[member].Text == "{") braces++;
                        else if (tokens[member].Text == "}") braces--;
                        member++;
                    }
                    if (braces != 0) return; // unsupported malformed body
                    continue;
                }
                int cursor = member;
                if (tokens[cursor].Text is "pub" or "private") cursor++;
                bool obsoleteMethodIntroducer = false;
                bool staticMethod = cursor < tokens.Count &&
                    tokens[cursor].Text == "static";
                if (staticMethod)
                {
                    // Static source methods use the same duplicate registry
                    // but a disjoint namespace and NO injected receiver.
                    cursor++;
                    if (cursor >= tokens.Count || tokens[cursor].Text != "fnc")
                    {
                        member++;
                        continue;
                    }
                    cursor++;
                }
                else if (cursor < tokens.Count && tokens[cursor].Text == "fnc")
                    cursor++; // compatibility introducer, never a callable name
                else if (cursor + 2 < tokens.Count &&
                    (tokens[cursor].Text is "mtd" or "method") &&
                    IsSimpleNominalWord(tokens[cursor + 1].Text) &&
                    tokens[cursor + 2].Text == "(")
                {
                    // Inspect a complete declaration before diagnosing the obsolete marker.
                    // A callable literally named method() is not an introducer.
                    obsoleteMethodIntroducer = tokens[cursor].Text == "method";
                    cursor++;
                }
                if (cursor < tokens.Count && tokens[cursor].Text == "constructor")
                {
                    // Constructors do not occupy ordinary method slots.
                    // Skip the signature and its body without counting calls.
                    member = cursor + 1;
                    while (member < tokens.Count &&
                           tokens[member].Text is not ("{" or ";" or "end"))
                        member++;
                    if (member < tokens.Count && tokens[member].Text == ";")
                        member++;
                    continue;
                }
                if (cursor + 1 >= tokens.Count ||
                    !IsSimpleNominalWord(tokens[cursor].Text) ||
                    tokens[cursor + 1].Text != "(")
                {
                    // Avoid interpreting an expression or field initializer
                    // as a method declaration. Class lowering stays disabled.
                    member++;
                    continue;
                }
                string name = tokens[cursor].Text;
                if (name is "constructor" or "fnc" or "static") {
                    member++;
                    continue;
                }
                int scan = cursor + 1;
                if (!TryReadNominalFormals(tokens, ref scan, out var first, owner, !staticMethod))
                {
                    member++;
                    continue;
                }
                bool explicitSelf = first.Count > 0 &&
                    (first[0] is "self" or "mut self");
                bool mutableSelf = first.Count > 0 && first[0] == "mut self";
                int values = explicitSelf ? first.Count - 1 : first.Count;
                if (explicitSelf && first.Count == 1 &&
                    scan < tokens.Count && tokens[scan].Text == "(")
                {
                    if (!TryReadNominalFormals(tokens, ref scan, out var second, owner, false))
                    {
                        member++;
                        continue;
                    }
                    values = second.Count;
                }
                // Only claim declaration identity for complete, simple
                // signatures with braced bodies, not accidental calls.
                if (scan + 2 >= tokens.Count ||
                    tokens[scan].Text is not (":" or "->") ||
                    !IsSimpleNominalWord(tokens[scan + 1].Text) ||
                    tokens[scan + 2].Text != "{")
                {
                    member++;
                    continue;
                }
                if (obsoleteMethodIntroducer)
                    throw new FormatException($"Obsolete method introducer; use mtd at offset {tokens[member].Offset}");
                try
                {
                    slots.DeclareLowered(owner, name, checked(values + (staticMethod ? 0 : 1)),
                        staticMethod ? ReceiverMethodNamespace.Static : ReceiverMethodNamespace.Instance,
                        explicitSelf: explicitSelf, mutableSelf: mutableSelf);
                }
                catch (FormatException error)
                {
                    throw new FormatException(
                        $"{error.Message}; nominal class/actor methods require receiver-erased method slots, " +
                        $"type/borrow checking and Native AOT CIL lowering at offset {tokens[cursor].Offset}", error);
                }
                int depth = 1;
                scan += 3;
                while (scan < tokens.Count && depth > 0)
                {
                    if (tokens[scan].Text == "{") depth++;
                    else if (tokens[scan].Text == "}") depth--;
                    scan++;
                }
                if (depth != 0) return; // malformed source stays fail-closed
                member = scan;
            }
            i = Math.Max(i,member);
        }
    }

    private static bool IsSimpleNominalWord(string value)
    {
        if (value.Length is < 1 or > MaxIdentifier) return false;
        if (!(value[0] is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_'))
            return false;
        return value.Skip(1).All(c =>
            c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9' or '_');
    }

    private static bool TryReadNominalFormals(
        IReadOnlyList<Token> tokens, ref int scan, out List<string> parameters,
        string owner, bool allowReceiver)
    {
        parameters = new List<string>();
        if (scan >= tokens.Count || tokens[scan++].Text != "(") return false;
        bool expectValue = true;
        while (scan < tokens.Count)
        {
            string next = tokens[scan].Text;
            if (next == ")")
            {
                if (expectValue && parameters.Count > 0) return false;
                scan++;
                return true;
            }
            if (next == "," || next == "(" || next == "{" || next == "}")
                return false;
            // Parse only scalar name/type groups, with no nested generics
            // or function type expressions in this syntax-only step.
            var parts = new List<string>();
            while (scan < tokens.Count &&
                   tokens[scan].Text is not ("," or ")"))
            {
                if (!IsSimpleNominalWord(tokens[scan].Text) || parts.Count >= 4)
                    return false;
                parts.Add(tokens[scan++].Text);
            }
            if (parts.Count is < 1 or > 3) return false;
            bool bareOrTypedReadSelf = parts[0] == "self";
            bool bareOrTypedMutSelf = parts.Count >= 2 &&
                parts[0] == "mut" && parts[1] == "self";
            if (bareOrTypedReadSelf || bareOrTypedMutSelf)
            {
                // Typed legacy receivers are declaration metadata, not values.
                // Only accept a typed receiver matching the nominal owner;
                // malformed or foreign receiver types stay fail-closed without
                // manufacturing a duplicate-method error.
                if (!allowReceiver || parameters.Count != 0) return false;
                if (bareOrTypedReadSelf)
                {
                    if (parts.Count > 2 ||
                        (parts.Count == 2 && parts[1] != owner)) return false;
                    parameters.Add("self");
                }
                else
                {
                    if (parts.Count < 2 || parts.Count > 3 ||
                        (parts.Count == 3 && parts[2] != owner)) return false;
                    parameters.Add("mut self");
                }
            }
            else
            {
                // Ordinary parameters require a type and a binding name;
                // a lone word cannot accidentally become an argument.
                if (parts.Count == 1 || parts[0] == "mut") return false;
                parameters.Add(string.Join(" ", parts));
            }
            if (scan < tokens.Count && tokens[scan].Text == ",")
            {
                scan++;
                expectValue=true;
            }
            else expectValue=false;
        }
        return false;
    }

    private readonly record struct Token(string Text, int Offset, bool NewlineBefore = false);
    private sealed class Lexer(string source, bool moduleMode = false,
        bool allowStaticTupleProjection = false, bool attachedStructTarget = false, bool ownedUnwind = false,
        bool ownedNominal = false,
        bool allowDotnetImport = false)
    {
        private int index;
        private bool previousWasWith;
        private bool previousWasString;
        private bool previousWasSync;
        private string previousToken = "", beforePreviousToken = "";
        private readonly Queue<string> recentTokens = new();
        private void Remember(string word)
        {
            if (recentTokens.Count == 5) recentTokens.Dequeue();
            recentTokens.Enqueue(word);
        }
        private bool insideBooleanLiteralPack;
        private bool insideConditionalSelectorList;
        private bool previousWasConst;
        private bool sawTupleDeclaration;
        private bool sawPatternDeclaration;
        private int patternBracketDepth;
        private bool scalarAliasLexicalCandidate;
        public Token Read()
        {
            bool newlineBefore = false;
            while (index < source.Length)
            {
                if (char.IsWhiteSpace(source[index]))
                {
                    newlineBefore |= source[index] is '\n' or '\r';
                    index++; continue;
                }
                if (source[index] == '/' && index + 1 < source.Length &&
                    source[index + 1] == '/')
                {
                    index += 2;
                    while (index < source.Length && source[index] is not ('\n' or '\r' or '\u0085' or '\u2028' or '\u2029')) index++;
                    continue;
                }
                // Match the shipping scalar lexer: comments are not source
                // tokens, including nested enum-looking text. Bound nesting
                // before any CFG/IR admission to avoid pathological input.
                if (source[index] == '/' && index + 1 < source.Length &&
                    source[index + 1] == '*')
                {
                    int start = index;
                    index += 2;
                    int depth = 1;
                    while (depth > 0)
                    {
                        if (index == source.Length)
                            throw new FormatException($"Unterminated block comment at offset {start}");
                        if (index + 1 < source.Length &&
                            source[index] == '/' && source[index + 1] == '*')
                        {
                            if (++depth > 128)
                                throw new FormatException($"Block comment nesting exceeds 128 at offset {start}");
                            index += 2;
                        }
                        else if (index + 1 < source.Length &&
                                 source[index] == '*' && source[index + 1] == '/')
                        {
                            depth--;
                            index += 2;
                        }
                        else index++;
                    }
                    continue;
                }
                break;
            }
            int offset = index;
            if (index == source.Length) return new Token("", index);
            char ch = source[index];
            bool precededByWith = previousWasWith;
            bool precededByString = previousWasString;
            previousWasWith = false;
            previousWasString = false;
            // The only newly admitted with prefix is a local scalar const
            // binding. All other uses keep the existing lexer denial.
            var withPrefix = precededByWith && ch == '{' ? recentTokens.ToArray() : Array.Empty<string>();
            bool scalarWith = !moduleMode && withPrefix.Length == 5 &&
                withPrefix[0] == "const" && withPrefix[2] == "=" &&
                PortableUnicodeIdentifier.IsName(withPrefix[1]) &&
                PortableUnicodeIdentifier.IsName(withPrefix[3]) && withPrefix[4] == "with";
            if (precededByWith && ch == '{' && !attachedStructTarget && !scalarWith)
                throw new FormatException(
                    $"WITH_BACKEND_UNSUPPORTED: immutable with requires checked rt copy/take, "
                    + $"owned field layout/drop and Native AOT reconstruction at offset {index}");
            // Keep safe-collection denial from current main in the separate
            // structured/linked parser, including when Option<int> is enabled.
            // Only standalone source following a lexical const Tuple declaration
            // may defer bracket admission to the verified static projection reader.
            // Brackets remain denied everywhere except the tightly scoped
            // named Boolean literal pack. Reader independently validates
            // the intrinsic identity, types, arity and literal-only shape.
            bool booleanPackBracket = false;
            if (ch == '[' && !insideBooleanLiteralPack && previousToken == "(" &&
                beforePreviousToken is ("And" or "Or" or "Xor"))
            {
                insideBooleanLiteralPack = true;
                booleanPackBracket = true;
            }
            else if (ch == ']' && insideBooleanLiteralPack)
            {
                insideBooleanLiteralPack = false;
                booleanPackBracket = true;
            }
            // Only the standalone reader owns the final per-offset proof.
            // Lexically admit candidate pattern brackets, not general arrays.
            bool patternBracket = false;
            if (allowStaticTupleProjection && ch == '[' &&
                (patternBracketDepth > 0 || previousToken == "in" ||
                 previousToken == "Pattern" && beforePreviousToken == "const" ||
                 sawPatternDeclaration && previousToken == "="))
            {
                if (++patternBracketDepth > 32)
                    throw new FormatException($"Pattern bracket nesting limit at offset {offset}");
                patternBracket = true;
            }
            else if (allowStaticTupleProjection && ch == ']' && patternBracketDepth > 0)
            {
                patternBracketDepth--;
                patternBracket = true;
            }
            // Admit exactly one candidate selector bracket pair before the
            // general collection gate; the statement reader validates its contents.
            bool conditionalSelectorBracket = false;
            if (!insideConditionalSelectorList && ch == '[' &&
                previousToken is ("^?=" or "return?="))
            {
                insideConditionalSelectorList = true;
                conditionalSelectorBracket = true;
            }
            else if (insideConditionalSelectorList && ch == ']')
            {
                insideConditionalSelectorList = false;
                conditionalSelectorBracket = true;
            }
            if (!ownedNominal && !conditionalSelectorBracket && !patternBracket && !booleanPackBracket &&
                !(allowStaticTupleProjection && sawTupleDeclaration))
                SafeCollectionSourceAdmission.RejectUnverifiedBracket(ch, offset);
            // Injection changes ownership and lifetime authority. The scalar
            // CIL bootstrap cannot treat an annotation as harmless metadata.
            // Perform this check after comments have been skipped so comment
            // text cannot trigger a false rejection.
            if (ch == '@')
            {
                int nameEnd = index + 1;
                nameEnd = PortableUnicodeIdentifier.End(source, nameEnd);
                string name = source[(index + 1)..nameEnd];
                if (name is "requires" or "ensures") { index++; return new Token("@", offset); }
                if (name is "Inject" or "StateBacked" or "MutableStateContainer" or "StateContainer")
                    throw new FormatException(
                        $"STATE_INJECTION_UNSUPPORTED: @{name} requires typed container ownership, borrow checks and Native AOT lowering at offset {offset}");
                // Only the local declaration boundary may admit a sigil.
                if (previousToken is "{" or ";" ||
                    (previousToken is "int" or "bool" && beforePreviousToken is "{" or ";"))
                {
                    beforePreviousToken = previousToken;
                    previousToken = "@";
                    Remember(previousToken);
                    index++;
                    return new Token("@", offset, newlineBefore);
                }
                throw new FormatException(
                    $"Annotations require verified compiler lowering at offset {offset}");
            }
            if (ch is '\'' or '"' or '\u0060')
            {
                index = QuotedSourceSyntax.Scan(source, offset);
                beforePreviousToken = previousToken;
                previousToken = source[offset..index];
                Remember(previousToken);
                return new Token(previousToken, offset, newlineBefore);
            }
            if (Digit(ch))
            {
                index++;
                while (index < source.Length)
                {
                    if (Digit(source[index])) { index++; continue; }
                    if (source[index] != '_') break;
                    if (index + 1 >= source.Length || !Digit(source[index + 1]))
                        throw new FormatException($"Invalid i64 digit separator at offset {index}");
                    index++;
                }
                if (ownedNominal && previousToken != ".") index = EndOfFraction(source, index);
                // Keep the structured i64-only parser aligned with the CIL
                // expression parser: no float/decimal token splitting.
                if (index < source.Length &&
                    ((source[index] == '.' && index + 1 < source.Length && Digit(source[index + 1])) ||
                     ((source[index] == 'e' || source[index] == 'E') && index + 1 < source.Length &&
                       (Digit(source[index + 1]) ||
                        ((source[index + 1] == '+' || source[index + 1] == '-') &&
                          index + 2 < source.Length && Digit(source[index + 2])))) ||
                     (source[index] == 'd' && (index + 1 == source.Length ||
                         PortableUnicodeIdentifier.PartWidth(source, index + 1) == 0))))
                    throw new FormatException($"Floating-point/decimal literal requires typed numeric lowering at offset {offset}");
            }
            else if (PortableUnicodeIdentifier.StartWidth(source, index) != 0)
            {
                index = PortableUnicodeIdentifier.End(source, index);
                string word = source[offset..index];
                if (word == "rt")
                    ContextualTaskBoundary.RejectRemovedRtFail(source, index, offset);
                ContextualTaskBoundary.CheckBangSeparator(source, word, index, offset);
                index = ActorPipeAdmission.ReadBang(source, word, index);
                if (word is "trap" or "throw" or "panic" or "raise" && index < source.Length &&
                    source[index] == '!' && (index + 1 == source.Length || source[index + 1] != '=') &&
                    !(index + 2 < source.Length && source[index + 1] == 'e' && source[index + 2] == 'q' &&
                        (index + 3 == source.Length ||
                        PortableUnicodeIdentifier.PartWidth(source, index + 3) == 0)))
                    index++;
                if (word == "nb" && StaticSelectAdmission.FollowedByRetiredSelect(source, index))
                    throw StaticSelectAdmission.Retired(offset);
                if (!ownedNominal && word == "select" &&
                    StaticSelectAdmission.FollowedByStaticSelect(source, offset))
                    throw StaticSelectAdmission.Unsupported(offset);
                // Ownership spelling is recognized from lexical tokens, not
                // raw regexes over comments/strings. The structured scalar
                // backend has no typed borrow/move/share HIR, so refuse it
                // before generic '!' or macro syntax can swallow the effect.
                // 'copy !foo' is not an ownership prefix: the verb must touch '!'.
                if ((word is "copy" or "take" or "move" or "borrow" or "share" || ownedNominal && word == "drop") &&
                    index < source.Length && source[index] == '!' &&
                    !(index + 1 < source.Length && source[index + 1] == '=') &&
                    !(index + 2 < source.Length && source[index + 1] == 'e' &&
                      source[index + 2] == 'q' &&
                      (index + 3 == source.Length ||
                       PortableUnicodeIdentifier.PartWidth(source, index + 3) == 0)))
                {
                    // Only the checked structured scalar profile admits copy.
                    // Borrow, move, share and linked-module ownership still fail closed.
                    if (!ownedNominal && !(ownedUnwind && word == "take") && (word != "copy" || moduleMode))
                        throw new FormatException(
                            $"OWNERSHIP_BANG_BACKEND_UNSUPPORTED: '{word}!' requires typed ownership and actor-arena Native AOT lowering at offset {offset}");
                    index++;
                    if (word == "copy" && index < source.Length && source[index] == '!')
                        index++;
                    if (index < source.Length && source[index] == '!')
                        throw new FormatException($"E_COPY_SYNTAX: at most two adjacent copy bangs at offset {offset}");
                }
                // The linked-module lexer also enforces the unsafe keyword
                // reservation before typed module binding and CIL emission.
                if (word == "unsafe")
                    throw new FormatException(
                        $"unsafe boundary requires checked effects, native grants and Native AOT lowering at offset {offset}");
                // The structured CFG frontend admits statically terminal
                // boolean guards. Its lexer must preserve the real token so
                // the typed Statement path validates and lowers it below.
                // The separate shipping scalar lexer remains fail-closed.
                if (word is "cpu" or "gpu" or "quantum" ||
                    (word == "nb" && !ownedNominal && !StaticSelectAdmission.FollowedByStaticSelect(source, index)))
                    throw new FormatException(
                        $"execution region '{word}' requires verified CPU/GPU Task lowering; no implicit CPU fallback at offset {offset}");
                // `nb! readch` is the same operation as `nb readch`.
                if (ownedNominal && word == "nb" && index < source.Length && source[index] == '!') index++;
                if (word == "task" && !previousWasSync && !ownedNominal)
                {
                    if (ContextualTaskBoundary.OpensBlock(source, index))
                        throw new FormatException(
                            $"execution task requires scheduler-aware Future/continuation lowering; no implicit inline execution at offset {offset}");
                }
            }
            // A source-level method may spell its result type with '->'.
            // Tokenize the pair even in scalar mode so nominal declarations
            // reach their bounded duplicate-slot check. The scalar Reader
            // still rejects arrow syntax outside its admitted grammar.
            else if (ch == '-' && index + 1 < source.Length &&
                     source[index + 1] == '>') index += 2;
            else if (ch == '\u2022') index++;
            else if (attachedStructTarget && ch == '<' && index + 1 < source.Length && source[index + 1] == '-') index += 2;
            else if (ownedNominal && index + 1 < source.Length && source.Substring(index, 2) is "++" or "--") index += 2;
            else if (ch == '~' && !(ownedNominal && source[(index + 1)..].TrimStart() is not (['{' or '[', ..] or [])))
                throw new FormatException(
                    $"TILDE_AGGREGATE_BACKEND_UNSUPPORTED: typed Map/Record literals require a checked AST, key domains, ownership, transactional constructor and NativeAOT layout at offset {offset}");
            else if (ch == '%')
                throw new FormatException(
                    $"noncanonical '%' source operator; use named Integer.rem/mod at offset {offset}");
            else if (ch == '^')
            {
                // The reader admits single caret only in return position.
                // Longest contiguous caret operator first; trivia cannot synthesize ^^=.
                index += index + 2 < source.Length && source[index + 1] == '^' && source[index + 2] == '=' ? 3 :
                    index + 1 < source.Length && source[index + 1] == '^' ? 2 : 1;
            }
            else if (ch == '!' && index + 2 < source.Length &&
                     source[index + 1] == 'e' && source[index + 2] == 'q' &&
                     (index + 3 == source.Length ||
                      PortableUnicodeIdentifier.PartWidth(source, index + 3) == 0))
            {
                // Contiguous AttoLang !eq alias; never split !equation.
                // Lower into the existing static typed CIL NotEqualI64 path.
                index += 3;
            }
            else if (ch == '=' && index + 1 < source.Length &&
                     source[index + 1] == '=') index += 2;
            // AttoLang's !eq is one indivisible binary token. It must not be
            // lexed as unary ! + identifier eq, nor as a prefix of !eqname.
            // Reuse the existing statically typed NotEqualI64 -> CIL Ceq+invert
            // pipeline. Legacy != remains admitted pending a versioned strict
            // source-profile migration; this change is additive only.
            else if (ch == '!' && index + 2 < source.Length &&
                     source[index + 1] == 'e' && source[index + 2] == 'q' &&
                     (index + 3 == source.Length ||
                      PortableUnicodeIdentifier.PartWidth(source, index + 3) == 0))
                index += 3;
            else if (ch == '!' && index + 1 < source.Length &&
                     source[index + 1] == '=') index += 2;
            else if (index + 1 < source.Length &&
                (((ch == '<' || ch == '>') && source[index + 1] == '=') ||
                 source.Substring(index, 2) is "->" or "=>" or "::" or ":=" or "&&" or "||"))
                index += 2;
            // Functional value application is a checked expression operator,
            // never an actor graph or a general closure capability.
            else if (index + 1 < source.Length &&
                     ((ch == '|' && source[index + 1] == '>') ||
                      (ch == '<' && source[index + 1] == '|')))
                index += 2;
            else if (ch == '|' && !moduleMode && !precededByString && !ownedUnwind && !scalarAliasLexicalCandidate)
            {
                // A direct file scalar denotation RHS is not a closure.
                // Keep the lexical gate closed; only refine its diagnostic.
                var prefix = recentTokens.ToArray();
                if (prefix.Length == 5 && prefix[0] == "denote" && prefix[1] == "type" &&
                    PortableUnicodeIdentifier.IsName(prefix[2]) && prefix[3] == "=")
                    throw new FormatException(
                        $"E_DENOTE_RHS_UNSUPPORTED: union denotation requires full type lowering at offset {offset}");
                throw new FormatException(
                    $"Lexical captures require checked closure lowering at offset {offset}");
            }
            // Prefix logical not already has typed boolean lowering in Unary.
            // Preserve the earlier != / !eq recognition and the separate
            // fail-closed macro and ownership admission gates.
            else if (ch is '!' or '¬' || ownedNominal && ch == '#') index++;
            else if (ch is '⧖' or '∂') index++;
            else if (conditionalSelectorBracket || patternBracket || booleanPackBracket || "()+-*/{}:;=<>.,?~&".IndexOf(ch) >= 0 ||
                (ch == '|' && (precededByString || ownedUnwind || scalarAliasLexicalCandidate)) ||
                (allowStaticTupleProjection && sawTupleDeclaration && ch is ('[' or ']')) ||
                (moduleMode && "[]/>!|&".IndexOf(ch) >= 0)) index++;
            else throw new FormatException($"Invalid character at offset {offset}");
            // Longest contiguous conditional-return marker; no trivia synthesis.
            if (source[offset..index] is ("return" or "^") &&
                index < source.Length && source[index] == '?')
            {
                index++;
                if (index < source.Length && source[index] == '=') index++;
            }
            var tokenText = source[offset..index];
            if (tokenText is "susp" or "⧖" or "∂") tokenText = "suspends";
            tokenText = PrimitiveSpelling.Resolve(tokenText, previousToken == ".");
            if (tokenText == "import" && !moduleMode && !allowDotnetImport)
                throw new FormatException("source imports require verified module graph lowering");
            if (tokenText == "enum" && !ownedNominal)
                throw new FormatException(
                    $"nominal enum overloads require compiler-bound dispatch (unsupported .NET bootstrap) at offset {offset}");
            previousWasWith = tokenText == "with";
            // Linked source retains the existing closed tagged-family boundary.
            if (moduleMode && !ownedNominal && tokenText is ("Result" or "Ok" or "Err"))
                throw new FormatException($"E_CORE_TYPE_LOWERING_UNSUPPORTED: linked Result ABI is not verified at offset {offset}");
            if (moduleMode && previousWasSync && tokenText == "task")
                throw new FormatException($"E_LINKED_SYNC_TASK_UNSUPPORTED: linked inline task ABI is not verified at offset {offset}");
            if (moduleMode && !ownedNominal && tokenText is ("trap" or "trap!" or "throw" or "throw!" or
                "raise" or "raise!" or "panic" or "panic!"))
                throw new FormatException($"E_LINKED_GUEST_EFFECT_UNSUPPORTED: linked guest effect ABI is not verified at offset {offset}");
            previousWasString = tokenText is "String" or "string";
            previousWasSync = tokenText == "sync";
            sawTupleDeclaration |= previousWasConst && tokenText == "Tuple";
            sawPatternDeclaration |= previousWasConst && tokenText == "Pattern";
            // A single bar is only a candidate union separator in a
            // standalone type declaration. Reader checks exact token usage.
            if (tokenText == ";") scalarAliasLexicalCandidate = false;
            else if (allowStaticTupleProjection && tokenText == "type" &&
                (previousToken.Length == 0 || previousToken == ";"))
                scalarAliasLexicalCandidate = true;
            previousWasConst = tokenText == "const";
            beforePreviousToken = previousToken;
            previousToken = tokenText;
            Remember(tokenText);
            return new Token(tokenText, offset, newlineBefore);
        }
    }

    private sealed partial class Reader(List<Token> tokens, LinkedModuleContext? linking = null,
        bool allowCoreNamespace = false, bool productionGuard = false,
        bool strictConditionals = false, bool allowDeferredStdout = false, string? sourceText = null,
        string? expectedPackageNamespace = null, bool allowNominalNamedNamespace = false,
        HashSet<string>? receiverClasses = null,
        DotnetHostImportPolicy? hostPolicy = null)
    {
        // ClassName marks an instance of a class without fields: not a value, only a receiver.
        private sealed record LocalBinding(IrValueType Type, StructuredBindingKind Kind,
            long? ConstantValue, string? StorageName = null, string? ClassName = null);
        private readonly List<Dictionary<string, LocalBinding>> scopes = new();
        private readonly List<HashSet<string>> localTypeScopes = new();
        // File-prefix scalar denotations use exactly the existing checked CIL
        // type identities; no runtime type object or source-token rewrite.
        private readonly Dictionary<string, IrValueType> scalarDenotations = new(StringComparer.Ordinal);
        // Constant scalar aggregates are compile-time values only; no hidden
        // managed object, dynamic descriptor or NativeAOT aggregate ABI.
        private sealed record StaticAggregate(ClosedAggregateShape Shape,
            IReadOnlyDictionary<string, StructuredExpr> Values, string? Wrapper = null, string? PairKey = null);
        private sealed record NamedAggregateType(string Wrapper, ClosedAggregateShape Shape);
        private readonly List<Dictionary<string, NamedAggregateType>> namedAggregateScopes = new();

        private NamedAggregateType? FindNamedAggregateType(string name)
        {
            for (int i = namedAggregateScopes.Count - 1; i >= 0; --i)
                if (namedAggregateScopes[i].TryGetValue(name, out var type)) return type;
            return null;
        }
        private readonly List<Dictionary<string, StaticAggregate>> aggregateScopes = new();
        private int aggregateSentinels;
        private StaticAggregate? FindAggregate(string name)
        {
            for (int i = aggregateScopes.Count - 1; i >= 0; --i)
                if (aggregateScopes[i].TryGetValue(name, out var value)) return value;
            return null;
        }

        private readonly Dictionary<string, StructuredFunction> functions = linking is null
            ? new(StringComparer.Ordinal) : new(linking.Methods, StringComparer.Ordinal);
        // Replaced while a file-local module is read: its own members come first there.
        private Dictionary<string, StructuredFunction> visible = linking is null
            ? new(StringComparer.Ordinal) : new(linking.Bindings, StringComparer.Ordinal);
        private readonly Dictionary<string, StructuredFunction> exports = new(StringComparer.Ordinal);
        private readonly List<string> functionOrder = linking is null ? new() : new(linking.MethodOrder);
        // Closed source-local single-int generic identity specialization.
        private readonly Dictionary<string, string> scalarGenericParameters = new(StringComparer.Ordinal);
        private string? declaredModule;
        // "end" for `define module M as ... end`, "}" for `define module M { ... }`.
        private string moduleEnd = "end";
        private bool namespaceHeader;
        private readonly HashSet<string> declaredModules = new(StringComparer.Ordinal);
        private Dictionary<string, StructuredFunction>? outsideModule;
        private readonly Dictionary<string, bool> moduleMembers = new(StringComparer.Ordinal);
        private bool mayFillFile, declarationSeen;
        private string? dotnetAlias;
        private int index, statements, loopDepth;
        private IrValueType activeReturnType = IrValueType.I64;
        // Only the scalar binding clause of an explicit -> Type :: body
        // admits comma as a statement boundary. Nested ordinary blocks do not.
        private bool commaBindingTerminator;
        // Track actual AST height, not just grammar recursion depth. A flat
        // 50,000-term sum must not construct a 50,000-level tree for later passes.
        // Records have structural equality; identity avoids recursive hashing.
        private readonly Dictionary<StructuredExpr, int> expressionHeights =
            new(ReferenceEqualityComparer.Instance);
        private int Height(StructuredExpr expression) =>
            expressionHeights.TryGetValue(expression, out int height) ? height : 1;
        private StructuredExpr CheckedBinary(int at, StructuredOperator op,
            StructuredExpr left, StructuredExpr right, IrValueType resultType)
        {
            int height = Math.Max(Height(left), Height(right)) + 1;
            if (height > MaxDepth)
                throw new FormatException($"Structured AST depth exceeds limit at offset {at}");
            var node = new StructuredBinary(at, op, left, right, resultType);
            expressionHeights.Add(node, height);
            return node;
        }
        private StructuredExpr CheckedConditional(int at, StructuredExpr test,
            StructuredExpr yes, StructuredExpr no)
        {
            int height = Math.Max(Height(test), Math.Max(Height(yes), Height(no))) + 1;
            if (height > MaxDepth)
                throw new FormatException($"Structured AST depth exceeds limit at offset {at}");
            var node = new StructuredConditional(at, test, yes, no, yes.Type);
            expressionHeights.Add(node, height);
            return node;
        }
        // Signed terminal handler literals are distinct from arbitrary checked expressions.
        private long CatchReturnLiteral(StructuredExpr expression, string diagnostic)
        {
            if (expression is StructuredInt integer) return integer.Value;
            if (expression is StructuredNegate negate &&
                negate.Value is StructuredInt magnitude && magnitude.Value >= 0)
                return -magnitude.Value;
            throw Error(diagnostic);
        }

        private StructuredExpr CheckedNegate(int at, StructuredExpr value)
        {
            int height = Height(value) + 1;
            if (height > MaxDepth)
                throw new FormatException($"Structured AST depth exceeds limit at offset {at}");
            var node = new StructuredNegate(at, value);
            expressionHeights.Add(node, height);
            return node;
        }
        private Token Current => tokens[index];
        private bool Take(string value)
        {
            if (Current.Text != value) return false;
            index++;
            return true;
        }
        private void Expect(string value)
        {
            if (!Take(value)) throw Error($"Expected '{value}'");
        }
        private FormatException Error(string reason) =>
            new($"{reason} at offset {Current.Offset}");
        private void Budget(int depth)
        {
            if (depth > MaxDepth) throw Error("Structured syntax nesting exceeds limit");
        }
        private readonly HashSet<int> verifiedTupleBrackets = new();
        private readonly HashSet<int> verifiedBooleanPackBrackets = new();
        private readonly HashSet<int> verifiedConditionalSelectorBrackets = new();
        public StructuredProgram ReadProgram()
        {
            if (Take("import"))
            {
                (hostPolicy ?? DotnetHostImportPolicy.DenyAll).RequireMathI64();
                Expect("dotnet");
                Expect("\"System.Math\"");
                Expect("as");
                var alias = Name();
                if (alias is "main" or "Integer" or "dotnet" or "Min" or "Max" or "Abs")
                    throw Error("Invalid .NET host alias");
                Expect(";");
                dotnetAlias = alias;
                // Reserve the alias for direct static call syntax throughout the
                // file. No declaration, local shadow, value or member escape.
                for (int i = index; i < tokens.Count; i++)
                    if (tokens[i].Text == alias && (i + 3 >= tokens.Count ||
                        tokens[i + 1].Text != "." || tokens[i + 2].Text is not ("Min" or "Max" or "Abs") ||
                        tokens[i + 3].Text != "(" || i > 0 && tokens[i - 1].Text == "."))
                        throw new FormatException($"Invalid .NET host alias use at offset {tokens[i].Offset}");
                // The terminal typed overflow catch has an explicit CFG region.
                // Keep foreign Abs with trap syntax denied until the distinct
                // Result/error transport path is independently qualified.
                bool usesAbs = false;
                for (int i = index; i + 2 < tokens.Count; i++)
                    usesAbs |= tokens[i].Text == alias && tokens[i + 1].Text == "." && tokens[i + 2].Text == "Abs";
                if (usesAbs && tokens.Any(t => t.Text is "trap" or "trap!"))
                    throw Error("Structured foreign overflow handlers are not yet qualified");
            }
            // Preserve existing standalone scalar denotations unless the file
            // contains a Pattern declaration or a pattern-type union prefix.
            bool patternPrelude = tokens.Any(t => t.Text == "Pattern") ||
                tokens.TakeWhile(t => t.Text is not ("fnc" or "routine")).Any(t => t.Text == "|");
            if (patternPrelude)
                while (true)
                {
                    if (Current.Text == "const" && index + 1 < tokens.Count && tokens[index + 1].Text == "Pattern")
                        ReadPatternConstant();
                    else if (Current.Text == "type" && index + 3 < tokens.Count && tokens[index + 2].Text == "=" &&
                        tokens[index + 3].Text is not ("struct" or "record"))
                        ReadPatternTypeAlias();
                    else break;
                }
            JoinModulePaths(tokens, 0, [], plainNames: true);
            var program = ReadDeclarations(true);
            foreach (var token in tokens)
            {
                if (token.Text is "[" or "]" && !verifiedTupleBrackets.Contains(token.Offset) &&
                    !verifiedBooleanPackBrackets.Contains(token.Offset) && !verifiedPatternBrackets.Contains(token.Offset) &&
                    !verifiedConditionalSelectorBrackets.Contains(token.Offset))
                    SafeCollectionSourceAdmission.RejectUnverifiedBracket(token.Text[0], token.Offset);
                if (patternTypeAliases.ContainsKey(token.Text) && !patternAliasUses.Contains(token.Offset))
                    throw new FormatException($"PATTERN_TYPE: alias requires a resolved pattern type position at offset {token.Offset}");
                if (patternConstants.ContainsKey(token.Text) && !patternNameUses.Contains(token.Offset))
                    throw new FormatException($"PATTERN_ESCAPE: compile-time Pattern name cannot escape or be shadowed at offset {token.Offset}");
            }
            return program;
        }

        internal IReadOnlyList<SourceImport> ReadImports()
        {
            string? currentNamespace = null;
            // File-level namespace metadata does not grant runtime objects
            // or ambient imports. The nominal package header admits a named
            // user scope while compiler-owned Core and exported file names
            // retain their authenticated identity checks.
            string? expectedNamespace = linking?.ExpectedPackageNamespace ?? expectedPackageNamespace;
            if (expectedNamespace is not null)
            {
                Take("use");
                Expect("namespace");
                string actual = Name();
                while (Take(".")) actual += "." + Name();
                Expect(";");
                if (actual != expectedNamespace)
                    throw Error("E_PACKAGE_NAMESPACE: exported file declares a different namespace");
                currentNamespace = actual;
            }
            else if (allowNominalNamedNamespace && Take("use"))
            {
                Expect("namespace");
                string root = Name();
                if (root is "atto" or "core" or "alloc" or "std")
                    throw Error("E_PACKAGE_NAMESPACE: compiler-owned namespace requires authenticated source provenance");
                currentNamespace = root;
                int components = 1;
                while (Take("."))
                {
                    if (++components > 8) throw Error("E_PACKAGE_NAMESPACE: named scope exceeds component budget");
                    currentNamespace += "." + Name();
                }
                Expect(";");
            }
            else if (Take("use"))
            {
                Expect("namespace");
                if (Name() != "atto") throw Error("Core namespace root must be atto");
                Expect(".");
                if (Name() != "core") throw Error("Core namespace tier must be core");
                Expect(".");
                string leaf = Name();
                if (leaf is not ("math" or "hash" or "cell"))
                    throw Error("Unregistered compiler-owned Core namespace");
                Expect(";");
                if (linking is null && !allowCoreNamespace)
                    throw Error("Core namespace requires authenticated Core import provenance");
                currentNamespace = "atto.core." + leaf;
                if (linking is not null)
                {
                    if (!string.Equals(linking.UnitIdentity, "@atto.core/" + leaf + ".atto",
                        StringComparison.Ordinal))
                        throw Error("Core namespace does not match compiler-owned unit identity");
                    declaredModule = leaf; // export adapter for legacy import module consumers
                    namespaceHeader = true;
                }
            }
            var imports = new List<SourceImport>();
            while (Take("import"))
            {
                int offset = Current.Offset;
                // Validate contextual path shape before any filesystem or
                // external lookup. Linking requires authenticated package metadata.
                if (Current.Text is "self" or "super" ||
                    (Current.Text == "pkg" && index + 1 < tokens.Count &&
                     tokens[index + 1].Text is "." or ";"))
                {
                    string logical = Current.Text;
                    index++;
                    int components = 1;
                    while (Take("."))
                    {
                        if (++components > 8 || Current.Text.Length > 64)
                            throw Error("E_IMPORT_PATH: contextual path exceeds budget");
                        if (Current.Text is "." or ";" or "")
                            throw Error("E_IMPORT_PATH: missing contextual path component");
                        logical += "." + Current.Text;
                        index++;
                    }
                    if (Take("as")) _ = Name();
                    Expect(";");
                    _ = ContextualImportPath.Normalize(logical, currentNamespace);
                    throw Error("E_UNSUPPORTED: contextual import requires authenticated package-export graph");
                }
                if (allowNominalNamedNamespace && AtSelections())
                {
                    imports.AddRange(ReadSelections(offset));
                    if (imports.Count > 64) throw Error("Import declaration budget exceeded");
                    continue;
                }
                if (allowNominalNamedNamespace &&
                    (TryReadFileNamespace(offset) ?? TryReadLibraryNamespace(offset)) is { } view)
                {
                    if (imports.Count >= 64) throw Error("Import declaration budget exceeded");
                    imports.Add(view);
                    continue;
                }
                // Closed compiler-owned namespace-first aliases only. Emit the
                // identical import record used by the existing authenticated
                // Core wildcard lane, never a caller-supplied path.
                if (Take("namespace"))
                {
                    string selected = Name();
                    string alias = Take("as") ? Name() : selected;
                    if (!Take("from"))
                        throw Error("import namespace requires manifest-verified multi-file package linker");
                    string selector = Current.Text;
                    if (selector.Length == 0) throw Error("import namespace requires manifest-verified multi-file package linker");
                    index++;
                    if (selector.Length >= 2 && (selector[0] == '"' || selector[0] == '\'') &&
                        selector[^1] == selector[0])
                        selector = selector[1..^1];
                    else if ((selector is "core" or "alloc" or "std") && Take("."))
                    {
                        if (Current.Text.Length == 0) throw Error("import namespace requires manifest-verified multi-file package linker");
                        selector += "." + Current.Text;
                        index++;
                        if (selector == "std.db" && Take("."))
                        {
                            selector += "." + Current.Text;
                            index++;
                        }
                    }
                    string? canonical = selector switch
                    {
                        "core.math" => "atto.core/math",
                        "core.hash" => "atto.core/hash",
                        "core.cell" => "atto.core/cell",
                        _ => null
                    };
                    if (canonical is null)
                    {
                        string[] parts = selector.Split('.');
                        if ((parts.Length == 2 || selector == "std.db.sqlite") &&
                            (parts[0] is "core" or "alloc" or "std") && parts[^1] == selected)
                        {
                            string path = "atto." + parts[0] + "/" + string.Join('/', parts.Skip(1));
                            // The same bundled registry authenticates both
                            // the namespace view and the historical module view.
                            if (OresSourceModuleCompiler.ResolveLayered(path) is not null)
                            {
                                UnsafeStdlibImportAdmission.RequireGuestSafe(path);
                                Expect(";");
                                if (imports.Count >= 64) throw Error("Import declaration budget exceeded");
                                imports.Add(new SourceImport("module", alias, path, offset, selected));
                                continue;
                            }
                        }
                    }
                    if (canonical is null || Current.Text != ";")
                        throw Error("import namespace requires manifest-verified multi-file package linker");
                    UnsafeStdlibImportAdmission.RequireGuestSafe(canonical);
                    Expect(";");
                    if (imports.Count >= 64) throw Error("Import declaration budget exceeded");
                    imports.Add(new SourceImport("builtin_namespace", alias, canonical, offset));
                    continue;
                }
                string kind;
                string name;
                if (Take("*"))
                {
                    // Narrow canonical builtin import selector:
                    // import * as math from "atto.core/math";
                    // Explicit 'pkg', local-file wildcards and third-party
                    // package namespaces require a separate verified linker.
                    Expect("as");
                    name = Name();
                    kind = "builtin_namespace";
                }
                else
                {
                    kind = Current.Text;
                    if (kind is not ("fnc" or "module") &&
                        !(allowNominalNamedNamespace && kind is ("class" or "struct" or "enum" or "interface" or "extension")))
                        throw Error("Linked source supports fnc, module and authenticated Core wildcard imports");
                    index++;
                    name = kind == "module" ? ModuleName() : Name();
                }
                string exportedName = name;
                if (kind != "builtin_namespace" && Take("as")) name = Name();
                Expect("from");
                bool packageImport = Take("pkg");
                if (packageImport && kind != "module")
                    throw Error("E_PACKAGE_SELECTOR_UNSUPPORTED: declared package exports support module selectors");
                if (kind is "module" or "fnc" or "extension" && !packageImport && Current.Text is "core" or "alloc" or "std" or "actor")
                {
                    string library = ReadLibraryName();
                    Expect(";");
                    if (imports.Count >= 64) throw Error("Import declaration budget exceeded");
                    imports.Add(new SourceImport(kind, name, library, offset, exportedName));
                    continue;
                }
                string quoted = QuotedSource();
                // Reject before physical lookup and graph linking, independently
                // of the standalone scalar parser's generic import denial.
                UnsafeStdlibImportAdmission.RequireGuestSafe(quoted[1..^1]);
                if (kind == "builtin_namespace" &&
                    quoted[1..^1] is not ("atto.core/math" or "atto.core/hash" or "atto.core/cell"
                        or "core/math" or "core/hash" or "core/cell"))
                    throw Error("E_CORE_NAMESPACE_IMPORT_AUTHORITY: wildcard imports require a compiler-owned Core namespace");
                index++;
                Expect(";");
                if (imports.Count >= 64) throw Error("Import declaration budget exceeded");
                imports.Add(new SourceImport(kind, name, quoted[1..^1], offset, exportedName, packageImport));
            }
            RejectUnlinkedAliases();
            return imports.AsReadOnly();
        }

        // A library name can also stand without quotes: `from std.fs`.
        private string ReadLibraryName()
        {
            string library = Current.Text;
            index++;
            while (Take(".")) library += "." + Name();
            if (!library.Contains('.')) throw Error("a library name has a layer and a unit, as in std.fs");
            UnsafeStdlibImportAdmission.RequireGuestSafe(library);
            return library;
        }

        private string QuotedSource()
        {
            string quoted = Current.Text;
            return quoted.Length >= 3 && quoted[0] is '"' or '\'' && quoted[^1] == quoted[0] && !quoted.Contains('\\') ? quoted
                : throw Error("Import requires an unescaped single- or double-quoted local source string");
        }

        // Several names of one file: `import fnc f, extension g as h from "./x.atto"`,
        // also in parentheses, and `extension [g, h]` for names of one kind.
        private bool AtSelections()
        {
            if (Current.Text == "(") return true;
            for (int at = index; tokens[at].Text is not (";" or ""); at++)
            {
                if (tokens[at].Text == "from" && tokens[at - 1].Text != "import" && tokens[at + 1].Text != ",") return false;
                if (tokens[at].Text is "," or "[") return true;
            }
            return false;
        }

        private List<SourceImport> ReadSelections(int offset)
        {
            var selected = new List<(string Kind, string Bound, string Declared)>();
            bool group = Take("(");
            string kind = "";
            void Select()
            {
                string declared = kind == "module" ? ModuleName() : Name();
                selected.Add((kind, Take("as") ? Name() : declared, declared));
            }
            do
            {
                // A kind word is a name when nothing follows that it could describe.
                if (Current.Text is "fnc" or "module" or "class" or "struct" or "enum" or "interface" or "extension" or "namespace" or "ns" &&
                    tokens[index + 1].Text is not ("," or "as" or "from" or ")" or "]"))
                {
                    kind = Current.Text == "ns" ? "namespace" : Current.Text;
                    index++;
                }
                if (kind.Length == 0) throw Error("an import of several names says what they are, as in `import fnc f, g from`");
                if (!Take("[")) { Select(); continue; }
                do Select(); while (Take(","));
                Expect("]");
            } while (Take(","));
            if (group) Expect(")");
            Expect("from");
            string source;
            if (Current.Text is "core" or "alloc" or "std" or "actor") source = ReadLibraryName();
            else
            {
                source = QuotedSource()[1..^1];
                UnsafeStdlibImportAdmission.RequireGuestSafe(source);
                index++;
            }
            Expect(";");
            return [.. selected.Select(item => new SourceImport(item.Kind, item.Bound, source, offset, item.Declared))];
        }

        // `import namespace x [as y] from "./x.atto"`. `ns` and no keyword mean the same
        // (atto-spec language/static-imports-v2.md). Every other source keeps its own reader.
        private SourceImport? TryReadFileNamespace(int offset)
        {
            string Text(int at) => at < tokens.Count ? tokens[at].Text : "";
            int at = index, source;
            if (Text(at) is "namespace" or "ns" && Text(at + 1) is not ("from" or "as")) at++;
            else if (Text(at) is "fnc" or "module" or "*") return null;
            source = Text(at + 1) == "as" ? at + 4 : at + 2;
            string path = Text(source);
            if (Text(source - 1) != "from" || path.Length < 4 || path[0] is not ('"' or '\'') || path[^1] != path[0] ||
                path.Contains('\\') || !(path[1] == '+' || path[1] == '.' && (path.StartsWith(path[0] + "./") || path.StartsWith(path[0] + "../"))))
                return null;
            index = at;
            string selected = Name(), alias = Take("as") ? Name() : selected;
            UnsafeStdlibImportAdmission.RequireGuestSafe(path[1..^1]);
            index = source + 1;
            Expect(";");
            return new SourceImport("namespace", alias, path[1..^1], offset, selected);
        }

        // `import [namespace | ns] x [as y] from std.x`, `import * as y from std.x` and `import std.x`.
        // The name stands for the library file, whatever that file calls its module.
        private SourceImport? TryReadLibraryNamespace(int offset)
        {
            string Text(int at) => at < tokens.Count ? tokens[at].Text : "";
            int at = index;
            // `import std.x [as y];`
            if (Text(at) is "core" or "alloc" or "std" or "actor" && Text(at + 1) == ".")
            {
                int end = at;
                while (Text(end + 1) == ".") end += 2;
                string path = string.Concat(tokens.Skip(at).Take(end - at + 1).Select(token => token.Text)), name = Text(end);
                if (Text(end + 1) is not (";" or "as") || OresSourceModuleCompiler.LibraryUnit(path) is not { } direct ||
                    direct is "core/math" or "core/hash" or "core/cell") return null;
                index = end + 1;
                string bound = Take("as") ? Name() : name;
                UnsafeStdlibImportAdmission.RequireGuestSafe(path);
                Expect(";");
                return new SourceImport("module", bound, path, offset, SharedLibraryUnits.ModuleName(direct, name));
            }
            bool all = Text(at) == "*" && Text(at + 1) == "as";
            if (all) at += 2;
            else if (Text(at) is "namespace" or "ns" && Text(at + 1) is not ("from" or "as")) at++;
            else if (Text(at) is "fnc" or "module" or "*") return null;
            int source = !all && Text(at + 1) == "as" ? at + 4 : at + 2;
            string first = Text(source);
            if (Text(source - 1) != "from" || first.Length == 0) return null;
            bool quoted = first[0] is '"' or '\'';
            if (quoted ? first.Length < 3 || first[^1] != first[0] || first.Contains('\\')
                    : first is not ("core" or "alloc" or "std" or "actor") || Text(source + 1) != ".") return null;
            int last = source;
            while (!quoted && Text(last + 1) == ".") last += 2;
            string library = quoted ? first[1..^1] : string.Concat(tokens.Skip(source).Take(last - source + 1).Select(token => token.Text));
            if (OresSourceModuleCompiler.LibraryUnit(library) is not { } unit ||
                unit is "core/math" or "core/hash" or "core/cell") return null; // these have a reader of their own
            index = at;
            string selected = Name(), alias = !all && Take("as") ? Name() : selected;
            string leaf = library.EndsWith(".atto", StringComparison.Ordinal) ? "" : library[(library.LastIndexOfAny(['.', '/']) + 1)..];
            if (!all && !library.Contains('/') && selected != leaf)
                throw Error($"library '{library}' has no namespace '{selected}'");
            UnsafeStdlibImportAdmission.RequireGuestSafe(library);
            index = last + 1;
            Expect(";");
            return new SourceImport("module", alias, library, offset, SharedLibraryUnits.ModuleName(unit, selected));
        }

        // A bounded declaration batch is normalized before any source module
        // discovery. Do not treat an acyclic alias as an executable constant.
        private bool AtAlias() => Current.Text == "define" && index + 1 < tokens.Count
            && tokens[index + 1].Text == "alias";

        private string ReadAliasPath()
        {
            string first = Name();
            if (first.Length > 64) throw Error("E_IMPORT_PATH: alias component too long");
            string path = first;
            int count = 1;
            while (Take("."))
            {
                if (++count > 8) throw Error("E_IMPORT_PATH: alias path too deep");
                string part = Name();
                if (part.Length > 64) throw Error("E_IMPORT_PATH: alias component too long");
                path += "." + part;
            }
            return path;
        }

        private void RejectUnlinkedAliases()
        {
            if (!AtAlias()) return;
            var aliases = new List<StaticImportGraph.Alias>();
            while (AtAlias())
            {
                index += 2;
                if (aliases.Count >= 256) throw Error("E_SOURCE_LIMIT: namespace alias budget exceeded");
                string left = ReadAliasPath();
                string name, reference;
                if (Take("=")) { name = left; reference = ReadAliasPath(); }
                else { Expect("as"); reference = left; name = Name(); }
                Expect(";");
                aliases.Add(new StaticImportGraph.Alias(name, reference));
            }
            StaticImportGraph.PrecheckAliases(aliases);
            throw Error("E_UNSUPPORTED: namespace aliases require authenticated static binding integration");
        }

        private bool frozenProvider;
        private string frozenMethodPrefix = "";
        private readonly Dictionary<string,Func<string,StructuredFunction>> frozenNamespaceBindings=new(StringComparer.Ordinal);
        internal StructuredLinkedUnit ReadFrozenNamespace(string expected, List<StaticImportGraph.Export> inventory, string methodPrefix, Func<string,string,StructuredFunction>? resolve,
            Func<string,string,Func<string,StructuredFunction>>? resolveNamespace)
        {
            // This entry point accepts bytes only from a verified snapshot.
            // Do not confer compiler-owned Core authority on any package.
            Expect("use"); Expect("namespace");
            string[] parts = expected.Split('.');
            for (int i=0; i<parts.Length; i++)
            {
                if (i != 0) Expect(".");
                if (Current.Text != parts[i]) throw Error("E_MANIFEST: provider namespace mismatch");
                index++;
            }
            Expect(";");
            var importedNames=new HashSet<string>(StringComparer.Ordinal);
            while(Take("import")) {
                if(resolve is null) throw Error("E_UNSUPPORTED: frozen provider imports require complete dependency closure");
                if(importedNames.Count>=32) throw Error("E_SOURCE_LIMIT: provider import budget exceeded");
                bool namespaceImport=Take("namespace");
                if(!namespaceImport) Expect("fnc");
                string member=Name(), binding=member;
                if(Take("as")) binding=Name();
                Expect("from"); Expect("pkg");
                string raw=Current.Text;
                if(raw.Length<3 || raw[0] is not ('"' or '\'') || raw[^1]!=raw[0] || raw.Contains('\\'))
                    throw Error("E_IMPORT_PATH: expected static package subpath");
                index++;
                Expect(";");
                if(!importedNames.Add(binding)) throw Error("E_DUPLICATE: provider import binding");
                if(namespaceImport) {
                    if(resolveNamespace is null) throw Error("E_UNSUPPORTED: frozen namespace import requires verified dependency binding");
                    frozenNamespaceBindings.Add(binding,resolveNamespace(raw[1..^1],member));
                } else {
                    var target=resolve(raw[1..^1],member);
                    visible.Add(binding,target);
                }
            }
            frozenProvider = true;
            frozenMethodPrefix = methodPrefix;
            var program = ReadDeclarations(false);
            inventory.Add(new StaticImportGraph.Export(expected,StaticImportGraph.Kind.Namespace,true));
            foreach (string name in visible.Keys.Where(x=>!importedNames.Contains(x)).OrderBy(x=>x,StringComparer.Ordinal))
                inventory.Add(new StaticImportGraph.Export(expected+"."+name,StaticImportGraph.Kind.Fnc,exports.ContainsKey(name)));
            return new StructuredLinkedUnit(program, null,
                new System.Collections.ObjectModel.ReadOnlyDictionary<string, StructuredFunction>(exports));
        }

        internal StructuredLinkedUnit ReadLinkedUnit()
        {
            IReadOnlyList<SourceImport> imports = ReadImports();
            JoinModulePaths(tokens, index, imports.Where(import => import.Kind == "module").Select(import => import.Binding), plainNames: true);
            foreach (SourceImport import in imports)
                if (import.Kind != "fnc") declaredModules.Add(import.Binding);
            if (AtModule(out _, out bool exposed) &&
                linking!.ExpectedPackageNamespace is not null && !exposed)
                throw Error("E_PACKAGE_NAMESPACE: package module must be public");
            var program = ReadDeclarations(linking!.Entry);
            return new StructuredLinkedUnit(program, declaredModule,
                new System.Collections.ObjectModel.ReadOnlyDictionary<string, StructuredFunction>(exports));
        }

        private bool AtModule(out int after, out bool exposed)
        {
            bool defined = exposed = false;
            for (after = index; after < tokens.Count; after++)
                if (tokens[after].Text == "define" && !defined) defined = true;
                else if (tokens[after].Text == "pub" && !exposed) exposed = true;
                else break;
            return defined && after < tokens.Count && tokens[after++].Text == "module";
        }

        // A module may fill its file, which makes it the module that importers
        // name, or stand beside other declarations, where its public functions
        // are called through its name and stay inside the file.
        private void OpenModule()
        {
            if (outsideModule is not null) throw Error("A module cannot be declared inside another module");
            AtModule(out index, out _);
            int at = Current.Offset;
            mayFillFile = linking is not null && !declarationSeen;
            declarationSeen = true;
            declaredModule = ModuleName();
            if (!declaredModules.Add(declaredModule))
                throw new FormatException($"Duplicate module '{declaredModule}' at offset {at}");
            if (Take("{")) moduleEnd = "}";
            else { Expect("as"); moduleEnd = "end"; }
            outsideModule = visible;
            visible = new(visible, StringComparer.Ordinal);
            moduleMembers.Clear();
        }

        private void CloseModule()
        {
            Expect(moduleEnd);
            bool fillsFile = mayFillFile && Current.Text.Length == 0;
            var inside = visible;
            visible = outsideModule!;
            outsideModule = null;
            foreach (var (name, exposed) in moduleMembers)
                if (!exposed) continue;
                else if (fillsFile) exports.Add(name, inside[name]);
                else visible.Add(declaredModule + "." + name, inside[name]);
            if (!fillsFile) declaredModule = null;
        }

        // Whether the body that starts here is the last thing in the file apart
        // from the closer of its module, which makes this `main` the entrypoint.
        private bool BodyEndsModuleAndFile()
        {
            int at = index;
            if (Current.Text == "{")
            {
                int open = 0;
                for (; tokens[at].Text.Length != 0; at++)
                    if (tokens[at].Text == "{") open++;
                    else if (tokens[at].Text == "}" && --open == 0) break;
            }
            else
            {
                at = tokens.Count - 3;
                if (tokens.Skip(index).Any(token => token.Text is "fnc" or "routine" or "module")) return false;
            }
            return at + 2 < tokens.Count && tokens[at + 1].Text == moduleEnd && tokens[at + 2].Text.Length == 0;
        }

        // One flat logical name such as foo.bar.baz (atto-spec import-selectors-v1).
        // It is not nested in foo.bar, and no prefix has to exist.
        private string ModuleName()
        {
            string path = Name();
            for (int count = 1; Take("."); path += "." + Name())
                if (++count > MaxModuleComponents) throw Error("Module name exceeds eight components");
            return path;
        }

        private StructuredProgram Finish(string name, IReadOnlyList<StructuredStmt> body)
        {
            if (outsideModule is not null) CloseModule();
            if (Current.Text.Length != 0) throw Error("Unexpected trailing token");
            return new StructuredProgram(name, body,
                new System.Collections.ObjectModel.ReadOnlyDictionary<string, StructuredFunction>(
                    new Dictionary<string, StructuredFunction>(functions, StringComparer.Ordinal)),
                Array.AsReadOnly(functionOrder.ToArray()));
        }

        private void ReadScalarDenotations(bool entry)
        {
            var targets = new Dictionary<string, string>(StringComparer.Ordinal);
            while (Take("denote"))
            {
                if (!entry || linking is not null || frozenProvider || declaredModule is not null || namespaceHeader)
                    throw Error("E_DENOTE_SCOPE_UNSUPPORTED: denotation requires standalone root source");
                if (Current.Text is "pub" or "private")
                    throw Error("E_DENOTE_VISIBILITY_UNSUPPORTED: explicit visibility requires linked type metadata");
                Expect("type");
                string name = Name();
                if (name[0] is < 'A' or > 'Z' ||
                    name.Any(c => !(c is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' or '_')) ||
                    CoreTypeRegistry.Lookup(name) is not null ||
                    CoreTypeRegistry.IsProtectedIdentity(name) ||
                    name is "Object" or "Actor" or "ActorRef" or "ActorMail" or "Error"
                        or "String" or "Boolean" or "Float" or "Integer" or "Record" or "Tuple"
                        or "Array" or "List" or "Vector" or "Slice" or "Map" or "Set" or "Pair"
                        or "Entry" or "Pointer" or "Channel" or "Future" or "Task" or "Duration"
                        or "UUID" or "Any" or "Never" or "Sendable" or "Serializable" or "Copyable"
                        or "DeepCopyable" or "Newable" or "Atomic" or "Mutex" or "RwLock" ||
                    targets.ContainsKey(name))
                    throw Error("E_DENOTE_NAME: fresh non-core uppercase type name required");
                if (targets.Count >= 512)
                    throw Error("E_DENOTE_LIMIT: file denotation budget exceeded");
                Expect("=");
                string target = Current.Text;
                if (target is not ("int" or "bool") &&
                    (target.Length == 0 || target[0] is < 'A' or > 'Z' ||
                     target.Any(c => !(c is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' or '_'))))
                    throw Error("E_DENOTE_RHS_UNSUPPORTED: expected int, bool or scalar denotation name");
                index++;
                Expect(";");
                targets.Add(name, target);
            }

            // Validate all aliases, including unused declarations, before
            // any type enters the checked scalar CIL lowering path.
            foreach (string name in targets.Keys)
            {
                if (scalarDenotations.ContainsKey(name)) continue;
                string current = name;
                var seen = new HashSet<string>(StringComparer.Ordinal);
                var path = new List<string>();
                IrValueType resolved;
                while (true)
                {
                    if (current is "int" or "bool")
                    {
                        CoreTypeRegistry.RequireExecutableStructuredNet(current, 0);
                        resolved = current == "int" ? IrValueType.I64 : IrValueType.Bool;
                        break;
                    }
                    if (scalarDenotations.TryGetValue(current, out resolved)) break;
                    if (!seen.Add(current))
                        throw Error("E_DENOTE_CYCLE: cyclic type denotation " + current);
                    if (!targets.TryGetValue(current, out string? next) || next is null)
                        throw Error("E_DENOTE_UNKNOWN: unresolved denotation target " + current);
                    path.Add(current);
                    current = next;
                }
                foreach (string alias in path) scalarDenotations.Add(alias, resolved);
            }
        }

        private StructuredProgram ReadDeclarations(bool entry)
        {
            ReadScalarDenotations(entry);
            // Acyclic helper declarations must precede main. The declaration
            // registry only contains *fully typechecked* earlier functions:
            // recursion, mutual recursion and forward references fail closed.
            while (true)
            {
                if (!frozenProvider && AtModule(out _, out _))
                {
                    OpenModule();
                    continue;
                }
                if (outsideModule is not null && Current.Text == moduleEnd &&
                    !(mayFillFile && tokens[index + 1].Text.Length == 0))
                {
                    CloseModule();
                    continue;
                }
                if (!entry && (Current.Text.Length == 0 || outsideModule is not null && Current.Text == moduleEnd))
                    return Finish("library", Array.Empty<StructuredStmt>());
                declarationSeen = true;
                if (TakeReceiverClass()) continue;
                bool defined = false, exposed = false;
                while (Current.Text is "define" or "pub")
                {
                    if (Take("define"))
                    {
                        if (defined) throw Error("Duplicate define modifier");
                        defined = true;
                    }
                    else
                    {
                        Expect("pub");
                        if (exposed) throw Error("Duplicate pub modifier");
                        exposed = true;
                    }
                }
                // A callable may declare suspension permission even when
                // this profile can prove it has no suspension points.
                if (!Take("susp")) Take("suspends");
                bool trapped = Take("trap") || Take("trap!");
                if (Current.Text is "class" or "actor")
                    throw Error("Nominal class/actor methods require receiver-erased method slots, type/borrow checking and Native AOT CIL lowering; unsupported in .NET structured frontend");
                bool ordinaryFunction = Take("fnc");
                bool marked = ordinaryFunction;
                if (!ordinaryFunction)
                {
                    if (frozenProvider) throw Error("E_UNSUPPORTED: frozen provider supports ordinary root functions only");
                    marked = Take("routine");
                }
                ReceiverHeader? receiver = null;
                if (!marked && receiverClasses is not null && Take("mtd"))
                {
                    if (trapped) throw Error("E_UNSUPPORTED: trap on a method is not lowered");
                    receiver = ReadReceiver();
                    marked = true;
                }
                int at = Current.Offset;
                IrValueType? prefixResult = null;
                bool wrapped = Take("<");
                bool bare = !wrapped && Current.Text is ("int" or "bool" or "void");
                if (wrapped || bare)
                {
                    if (frozenProvider && bare)
                        throw Error("E_UNSUPPORTED: frozen provider bare prefix requires separate qualification");
                    prefixResult = Take("void") ? IrValueType.Void : Type();
                    if (wrapped) Expect(">");
                    bool separator = Take("•") || Take("<-");
                    if (!separator && Current.Text == "<" && index + 1 < tokens.Count &&
                        tokens[index + 1].Text == "-" &&
                        Current.Offset + 1 == tokens[index + 1].Offset)
                    {
                        index += 2;
                        separator = true;
                    }
                    if (frozenProvider && separator)
                        throw Error("E_UNSUPPORTED: frozen provider prefix separator requires separate qualification");
                    if (bare && !separator)
                        throw Error("E_RETURN_ANNOTATION: bare prefix requires contiguous <- or •");
                }
                else if (!marked)
                    throw Error("Expected fnc/routine or typed return prefix");
                string name = Name();
                // This NativeAOT slice does not lower once-only initialization
                // barriers. Do not silently compile a lifecycle hook into an
                // ordinary public CIL method reachable through imports.
                if (name == "init" && receiver is null)
                    throw Error("module init requires once-only reachable initialization lowering");
                if (Take("<"))
                {
                    if (prefixResult.HasValue)
                        throw Error("E_GENERIC_UNSUPPORTED: angle return with generic callable binder requires checked generic result resolution");
                    // Admit only a provably parametric identity body. No
                    // runtime generic ABI, reflection, or erased fallback.
                    if (!ordinaryFunction || !entry || exposed || trapped ||
                        linking is not null || frozenProvider || declaredModule is not null ||
                        name == "main" || visible.ContainsKey(name) ||
                        scalarGenericParameters.Count >= 16 || functions.Count >= MaxHelpers)
                        throw Error("E_GENERIC_UNSUPPORTED: private root identity profile required");
                    string generic = Name();
                    if (scalarDenotations.ContainsKey(generic) || generic == name || generic == "_" || generic == "void")
                        throw Error("E_GENERIC_BINDER: invalid type binder");
                    Expect(">");
                    Expect("(");
                    string parameter;
                    if (Current.Text == generic &&
                        index + 1 < tokens.Count && tokens[index + 1].Text != ":")
                    {
                        Expect(generic);
                        parameter = Name();
                    }
                    else
                    {
                        parameter = Name();
                        Expect(":");
                        Expect(generic);
                    }
                    if (parameter == generic || parameter == name || parameter == "_")
                        throw Error("E_GENERIC_BINDER: invalid value binder");
                    Expect(")");
                    if (!Take("->")) Expect(":");
                    Expect(generic);
                    Expect("{");
                    Expect("return");
                    Expect(parameter);
                    Expect(";");
                    Expect("}");
                    var read = new StructuredRead(at, parameter, IrValueType.I64);
                    var identity = new StructuredFunction(name,
                        Array.AsReadOnly(new[] { new StructuredParameter(parameter, IrValueType.I64) }),
                        IrValueType.I64, read,
                        Array.AsReadOnly<StructuredStmt>(new StructuredStmt[] { new StructuredReturn(at, read) }));
                    scalarGenericParameters.Add(name, generic);
                    functions.Add(name, identity);
                    visible.Add(name, identity);
                    functionOrder.Add(name);
                    continue;
                }
                Expect("(");
                if (Current.Text == "(")
                    throw Error("Tuple-v2 shorthand parameter requires typed tuple ownership/ABI lowering");
                var parameters = new List<StructuredParameter>();
                var parameterTypes = new Dictionary<string, LocalBinding>(StringComparer.Ordinal);
                if (receiver is { Named: true }) parameterTypes.Add("self", Instance(receiver.ClassName));
                if (Current.Text != ")")
                {
                    do
                    {
                        if (parameters.Count >= MaxParameters)
                            throw Error("Typed helper parameter budget exceeded");
                        // Both x: int and int x use the same static ABI slot.
                        // The name-level '?' in x?: int is a distinct,
                        // as-yet-unlowered omission contract, not Option<T>.
                        bool rebind = Current.Text == "rebind" && index + 1 < tokens.Count && tokens[index + 1].Text != ":";
                        if (rebind) index++;
                        if (rebind && Current.Text == "mut") throw Error("PARAM_REBIND_UNSUPPORTED: mutable reference formal");
                        if (rebind && Current.Text == "rebind" && index + 1 < tokens.Count && tokens[index + 1].Text != ":")
                            throw Error("PARAM_REBIND_MODIFIER: duplicate rebind marker");
                        string? nameFirst = null;
                        if (index + 2 < tokens.Count &&
                            tokens[index + 1].Text == "?" &&
                            tokens[index + 2].Text == ":")
                            throw Error("E_OPTIONAL_FORMAL_ABI_UNSUPPORTED: name-first 'x?: T' requires checked omission and full-arity ABI");
                        if (index + 1 < tokens.Count && tokens[index + 1].Text == ":")
                        {
                            nameFirst = Name();
                            Expect(":");
                        }
                        IrValueType type = Type();
                        if (type == IrValueType.FixedArrayI64)
                            throw Error("E_ARRAY_ABI_UNSUPPORTED: fixed array parameters need verified scalar layout ABI");
                        string parameter = nameFirst ?? Name();
                        if (Current.Text is "?" or "=")
                            throw Error("E_OPTIONAL_FORMAL_ABI_UNSUPPORTED: name-level '?' and parameter defaults require checked full-arity binding");
                        if (rebind && type is not (IrValueType.I64 or IrValueType.Bool))
                            throw Error("PARAM_REBIND_UNSUPPORTED: only copied scalar formals are admitted");
                        if (!parameterTypes.TryAdd(parameter,
                            new LocalBinding(type, rebind ? StructuredBindingKind.Let : StructuredBindingKind.Val, null)))
                            throw Error("Duplicate typed helper parameter");
                        parameters.Add(new StructuredParameter(parameter, type));
                    }
                    while (Take(","));
                }
                Expect(")");
                if (parameters.Sum(p => p.Type == IrValueType.OptionI64 ? 2 : 1)
                    > OresCfgVerifier.MaxMethodParameters)
                    throw Error("E_OPTION_ABI_BUDGET: flattened parameters exceed the verified method slot limit");
                bool arrowReturn = false;
                IrValueType resultType;
                if (prefixResult is IrValueType prefix)
                {
                    if (Current.Text is ":" or "->")
                        throw Error("E_RETURN_ANNOTATION: duplicate return type");
                    resultType = prefix;
                }
                else
                {
                    arrowReturn = Take("->");
                    if (!arrowReturn) Expect(":");
                    if (Current.Text == "(")
                        throw Error("Tuple-v2 shorthand return requires typed tuple ownership/ABI lowering");
                    resultType = Take("void") ? IrValueType.Void : Type();
                }
                if (resultType == IrValueType.FixedArrayI64)
                    throw Error("E_ARRAY_ABI_UNSUPPORTED: fixed array method results need verified scalar layout ABI");
                if (name == "main" && receiver is null && entry && (outsideModule is null || mayFillFile && BodyEndsModuleAndFile()))
                {
                    if (visible.ContainsKey(name)) throw Error("Entry main conflicts with an imported callable");
                    activeReturnType = IrValueType.I64;
                    if (trapped || parameters.Count != 0 || resultType != IrValueType.I64)
                        throw new FormatException($"main must have signature ():int at offset {at}");
                    var (body, returns) = arrowReturn && Current.Text == "::"
                        ? CommaBody(0) : CallableBlock(prefixResult.HasValue);
                    if (!returns) throw Error("RETURN_EXPLICIT_REQUIRED: not every main path returns int");
                    return Finish("main", body);
                }
                if (frozenNamespaceBindings.ContainsKey(name))
                    throw Error("E_DUPLICATE: provider callable shadows namespace binding");
                // A module member may reuse the name of a function outside the
                // module, but not of an import or of another member.
                if (receiver is not null)
                {
                    if (FindMethod(receiver.ClassName, name, parameters.Count) is not null)
                        throw new FormatException($"Duplicate method {receiver.ClassName}.{name}/{parameters.Count} at offset {at}");
                }
                else if (outsideModule is null ? visible.ContainsKey(name)
                    : moduleMembers.ContainsKey(name) || linking?.Bindings.ContainsKey(name) == true)
                    throw new FormatException($"Duplicate typed helper at offset {at}");
                if (functions.Count + (trapped ? 2 : 1) > MaxHelpers)
                    throw Error("Typed helper declaration budget exceeded");
                // All helper bodies now share the same checked typed block
                // parser as main. The separate MethodDef ABI isolates locals.
                activeReturnType = resultType;
                methodClass = receiver?.ClassName;
                scopes.Add(parameterTypes);
                var (helperBody, helperReturns) = arrowReturn && Current.Text == "::"
                    ? CommaBody(0) : CallableBlock(prefixResult.HasValue);
                scopes.RemoveAt(scopes.Count - 1);
                methodClass = null;
                if (!helperReturns && resultType != IrValueType.Void)
                    throw Error("RETURN_EXPLICIT_REQUIRED: not every non-void helper path returns");
                if (!helperReturns && resultType == IrValueType.Void)
                {
                    // Compiler-owned empty-stack terminator for permissible
                    // void fallthrough, not an implicit source value return.
                    var completed = helperBody.ToList();
                    completed.Add(new StructuredReturnVoid(at));
                    helperBody = Array.AsReadOnly(completed.ToArray());
                }
                StructuredExpr? inlineReturn =
                    helperBody.Count == 1 && helperBody[0] is StructuredReturn only
                        ? only.Value : null;
                if (receiver is not null)
                {
                    AddMethod(receiver.ClassName, name, exposed, Array.AsReadOnly(parameters.ToArray()),
                        resultType, inlineReturn, helperBody);
                    continue;
                }
                string path = outsideModule is null ? name : declaredModule + "." + name;
                // A module that fills its file keeps the plain member names in the
                // emitted assembly, so a first module takes them until it has ended.
                string emitted = mayFillFile && outsideModule is not null ? name : path;
                if (linking is not null && functions.ContainsKey(linking.CanonicalName(emitted))) emitted = "." + name;
                string methodName = linking?.CanonicalName(emitted) ?? (frozenMethodPrefix + path);
                var declaration = new StructuredFunction(methodName,
                    Array.AsReadOnly(parameters.ToArray()), resultType,
                    inlineReturn, helperBody);
                if (trapped) declaration = WrapTrappedCallable(declaration, at);
                functions.Add(methodName, declaration);
                visible[name] = declaration;
                if (outsideModule is not null)
                {
                    moduleMembers.Add(name, exposed);
                    visible[path] = declaration;
                }
                else if (exposed) exports.Add(name, declaration);
                functionOrder.Add(methodName);
            }
        }
        /// <summary>
        /// Typed comma expression body. A final expression implicitly returns;
        /// previous bindings and intermediate expressions preserve strict order
        /// through the existing structured AST/CIL local machinery. This parser
        /// remains a scalar subset: nominal class/actor methods fail closed.
        /// </summary>
        private (IReadOnlyList<StructuredStmt> Body, bool Returns) CommaBody(int depth)
        {
            Budget(depth);
            if (productionGuard)
                throw Error("RETURN_EXPLICIT_REQUIRED: production structured declarations require a block with an explicit value return");
            Expect("::");
            scopes.Add(new Dictionary<string, LocalBinding>(StringComparer.Ordinal));
            localTypeScopes.Add(new HashSet<string>(StringComparer.Ordinal));
            aggregateScopes.Add(new Dictionary<string, StaticAggregate>(StringComparer.Ordinal));
            namedAggregateScopes.Add(new Dictionary<string, NamedAggregateType>(StringComparer.Ordinal));
            var body = new List<StructuredStmt>();
            bool terminated = false;
            while (Current.Text != "end")
            {
                if (Current.Text.Length == 0) throw Error("Unterminated comma expression body");
                if (Current.Text == ",") throw Error("Empty comma expression body item");
                if (terminated) throw Error("Unreachable comma expression body item");
                if (++statements > MaxStatements)
                    throw Error("Structured statement budget exceeded");
                if ((Current.Text is "let" or "val" or "const") || StartsScalarTypeFirst())
                {
                    bool previous = commaBindingTerminator;
                    commaBindingTerminator = true;
                    try
                    {
                        var (declaration, returns) = Statement(depth + 1);
                        body.Add(declaration);
                        terminated = returns;
                    }
                    finally { commaBindingTerminator = previous; }
                    if (!Take(",")) throw Error("Comma body local requires following ','");
                    if (Current.Text is "," or "end" or "")
                        throw Error("Comma body requires an item after ','");
                    continue;
                }
                if (Take("return"))
                {
                    // Compatibility with the Java :: callable parser:
                    // the trailing semicolon is optional at 'end'. Checking
                    // the terminal type still goes through the same rule
                    // as a braced return, not an unchecked implicit value.
                    int returnAt = tokens[index - 1].Offset;
                    var returned = Expr(depth + 1);
                    Require(returned, activeReturnType,
                        "Comma body explicit return does not match callable result type");
                    if (Current.Text != "end") Expect(";");
                    body.Add(new StructuredReturn(returnAt, returned));
                    terminated = true;
                    if (Current.Text != "end") throw Error("Return must terminate comma body");
                    continue;
                }
                int at = Current.Offset;
                var expression = Expr(depth + 1);
                if (Take(","))
                {
                    if (Current.Text is "," or "end" or "")
                        throw Error("Comma body requires an item after ','");
                    // A hidden local forces exactly-once evaluation in source
                    // order, including any checked helper-call side effects.
                    string temporary = "$comma_effect_" + body.Count.ToString(CultureInfo.InvariantCulture);
                    if (scopes[^1].ContainsKey(temporary))
                        throw Error("Duplicate compiler-owned comma temporary");
                    scopes[^1].Add(temporary,
                        new LocalBinding(expression.Type, StructuredBindingKind.Readonly, null));
                    body.Add(new StructuredLet(at, temporary, expression.Type, expression,
                        StructuredBindingKind.Readonly));
                    continue;
                }
                Require(expression, activeReturnType,
                    "Comma body result does not match callable result type");
                body.Add(new StructuredReturn(at, expression));
                terminated = true;
            }
            Expect("end");
            scopes.RemoveAt(scopes.Count - 1);
            localTypeScopes.RemoveAt(localTypeScopes.Count - 1);
            aggregateScopes.RemoveAt(aggregateScopes.Count - 1);
            namedAggregateScopes.RemoveAt(namedAggregateScopes.Count - 1);
            if (!terminated) throw Error("Non-void comma body requires terminal expression");
            return (Array.AsReadOnly(body.ToArray()), true);
        }

        private (IReadOnlyList<StructuredStmt> Body, bool Returns) CallableBlock(bool prefixResult)
        {
            if (Current.Text != "begin") return Block(0);
            string text = sourceText ?? throw Error("E_RETURN_FIRST_BEGIN: source text required");
            if (!prefixResult || linking is not null || frozenProvider)
                throw Error("E_RETURN_FIRST_BEGIN: standalone typed prefix required");
            var begin = Current;
            var preceding = tokens[index - 1];
            bool LineBreak(int from, int to)
            {
                for (int i = from; i < to; ++i)
                    if (text[i] is '\n' or '\r' or '\u0085' or '\u2028' or '\u2029') return true;
                return false;
            }
            if (!LineBreak(preceding.Offset + preceding.Text.Length, begin.Offset))
                throw Error("E_RETURN_FIRST_BEGIN: begin must start on the next line");
            if (index + 1 >= tokens.Count ||
                !LineBreak(begin.Offset + begin.Text.Length, tokens[index + 1].Offset))
                throw Error("E_RETURN_FIRST_BEGIN: begin must be alone on its line");
            var result = Block(0, "begin", "end");
            if (!Take(".")) Take(";");
            return result;
        }

        private (IReadOnlyList<StructuredStmt> Body, bool Returns) Block(int depth,
            string opening = "{", string closing = "}")
        {
            Budget(depth);
            Expect(opening);
            scopes.Add(new Dictionary<string, LocalBinding>(StringComparer.Ordinal));
            localTypeScopes.Add(new HashSet<string>(StringComparer.Ordinal));
            aggregateScopes.Add(new Dictionary<string, StaticAggregate>(StringComparer.Ordinal));
            namedAggregateScopes.Add(new Dictionary<string, NamedAggregateType>(StringComparer.Ordinal));
            var body = new List<StructuredStmt>();
            bool terminated = false;
            while (Current.Text != closing)
            {
                if (Current.Text.Length == 0) throw Error("Unterminated block");
                if (closing == "done" && Current.Text is ("}" or "else" or "fi" or "end"))
                    throw Error("Unterminated keyword while: expected 'done'");
                if (terminated) throw Error("Unreachable statement");
                if (++statements > MaxStatements)
                    throw Error("Structured statement budget exceeded");
                var (statement, returns) = Statement(depth + 1);
                body.Add(statement);
                terminated = returns;
            }
            Expect(closing);
            scopes.RemoveAt(scopes.Count - 1);
            localTypeScopes.RemoveAt(localTypeScopes.Count - 1);
            aggregateScopes.RemoveAt(aggregateScopes.Count - 1);
            namedAggregateScopes.RemoveAt(namedAggregateScopes.Count - 1);
            return (Array.AsReadOnly(body.ToArray()), terminated);
        }
        // The existing bracketed CFG path remains available. Canonical ores.core
        // also uses 'if predicate; do ... [else ...] fi' without braces.
        // Close lexical scopes at each arm; never turn source into rewritten C#.
        private (IReadOnlyList<StructuredStmt> Body, bool Returns) DelimitedArm(int depth, bool outerElse = false)
        {
            Budget(depth);
            scopes.Add(new Dictionary<string, LocalBinding>(StringComparer.Ordinal));
            localTypeScopes.Add(new HashSet<string>(StringComparer.Ordinal));
            aggregateScopes.Add(new Dictionary<string, StaticAggregate>(StringComparer.Ordinal));
            namedAggregateScopes.Add(new Dictionary<string, NamedAggregateType>(StringComparer.Ordinal));
            var body = new List<StructuredStmt>();
            bool terminated = false;
            while (Current.Text is not ("elif" or "else" or "fi"))
            {
                if (Current.Text.Length == 0 || Current.Text == "}")
                    throw Error("Unterminated Oreslang if/do/fi arm");
                if (terminated) throw Error("Unreachable statement");
                if (++statements > MaxStatements)
                    throw Error("Structured statement budget exceeded");
                var (statement, returns) = Statement(depth + 1, outerElse, keywordArm: true);
                body.Add(statement);
                terminated = returns;
            }
            scopes.RemoveAt(scopes.Count - 1);
            localTypeScopes.RemoveAt(localTypeScopes.Count - 1);
            aggregateScopes.RemoveAt(aggregateScopes.Count - 1);
            namedAggregateScopes.RemoveAt(namedAggregateScopes.Count - 1);
            return (Array.AsReadOnly(body.ToArray()), terminated);
        }

        // Guard's else/end failure arm has its own lexical scope, exactly
        // like Block({ ... }). It cannot capture or leak local bindings into
        // the continuation, and all reachable paths must be terminal.
        private (IReadOnlyList<StructuredStmt> Body, bool Returns) GuardKeywordArm(int depth)
        {
            Budget(depth);
            scopes.Add(new Dictionary<string, LocalBinding>(StringComparer.Ordinal));
            localTypeScopes.Add(new HashSet<string>(StringComparer.Ordinal));
            aggregateScopes.Add(new Dictionary<string, StaticAggregate>(StringComparer.Ordinal));
            namedAggregateScopes.Add(new Dictionary<string, NamedAggregateType>(StringComparer.Ordinal));
            try
            {
                var body = new List<StructuredStmt>();
                bool terminated = false;
                while (Current.Text != "end")
                {
                    if (Current.Text.Length == 0 || Current.Text is "}" or "fi")
                        throw Error("E_GUARD: expected 'end' to close keyword guard");
                    if (terminated) throw Error("E_GUARD: unreachable statement after terminal failure");
                    if (++statements > MaxStatements)
                        throw Error("Structured guard statement budget exceeded");
                    var (statement, returns) = Statement(depth + 1);
                    body.Add(statement);
                    terminated = returns;
                }
                Expect("end");
                return (Array.AsReadOnly(body.ToArray()), terminated);
            }
            finally
            {
                scopes.RemoveAt(scopes.Count - 1);
                localTypeScopes.RemoveAt(localTypeScopes.Count - 1);
                aggregateScopes.RemoveAt(aggregateScopes.Count - 1);
                namedAggregateScopes.RemoveAt(namedAggregateScopes.Count - 1);
            }
        }

        // Type-first aggregate binder, limited to the existing checked scalar
        // structured CIL profile. Tuple slots use decimal keys internally;
        // their wrapper kind is separate from Record and struct.
        private bool StartsNamedAggregate()
        {
            if (Current.Text != "const" || index + 3 >= tokens.Count) return false;
            string kind = tokens[index + 1].Text;
            if (kind is not ("Record" or "Tuple" or "struct"))
            {
                if (tokens[index + 2].Text != "=") return false;
                if (tokens[index + 3].Text == "{") return true;
                if (tokens[index + 3].Text == "." && index + 4 < tokens.Count && tokens[index + 4].Text == "{") return true;
                if (index + 5 < tokens.Count && tokens[index + 4].Text == "with" && tokens[index + 5].Text == "{") return true;
                // Do not reinterpret an ordinary grouped scalar expression.
                return tokens[index + 3].Text == "(" &&
                    (tokens[index + 4].Text is (")" or ":") ||
                     index + 5 < tokens.Count && tokens[index + 5].Text is (":" or "=" or ":="));
            }
            if (tokens[index + 2].Text == "<") return true;
            return index + 4 < tokens.Count && tokens[index + 3].Text == "=" &&
                (kind == "Record" ? (tokens[index + 4].Text is ("{" or "(") ||
                    tokens[index + 4].Text == "." && index + 5 < tokens.Count && tokens[index + 5].Text == "{")
                    : tokens[index + 4].Text == (kind == "struct" ? "{" : "("));
        }

        // Aggregate names are erased by static scalar lowering. Do not let
        // this path accept language keywords that the ordinary parser rejects
        // (or that belong to unsupported statement forms).
        private string NamedAggregateIdentifier(bool typeAlias = false)
        {
            string name = Current.Text;
            if (name is "infer" or "unsafe" or "sync" or "task" or "pipe" or "rpipe"
                or "def" or "namespace" or "contract" or "conforms" or "interface"
                or "trait" or "types" or "typeof" or "abstract" or "extends" or "implements"
                or "impl" or "using" or "pure" or "suspends" or "generator" or "yield"
                or "nlex" or "begin" or "self" or "super" or "static" or "private" or "mut"
                or "then" or "elif" or "elseif" or "done" or "for" or "of" or "block"
                or "switch" or "maybe" or "matches" or "over" or "default" or "recover"
                or "defer" or "persistent" or "durable" or "shared" or "untrusted"
                or "spawn" or "rt" or "await" or "nb" or "cb" or "select"
                or "readch" or "writech" or "eq" or "neq" or "null" or "void"
                or "obj" or "arr" or "cpu" or "gpu" or "quantum")
                throw Error("E_TYPE_NAME: reserved aggregate identifier");
            if (typeAlias && (CoreTypeRegistry.Lookup(name) is not null ||
                CoreTypeRegistry.IsProtectedIdentity(name) ||
                name is "Record" or "Tuple" or "Pointer" or "ActorRef" or "ActorMail"
                    or "ReadLoan" or "WriteLoan" or "AtomicInt" or "AtomicBool"
                    or "RwLock" or "Mutex" or "boolean"))
                throw Error("E_TYPE_NAME: compiler-owned aggregate type name");
            return Name();
        }

        private (StructuredStmt Statement, bool Returns) NamedAggregate(int depth, int at)
        {
            Expect("const");
            bool explicitWrapper = Current.Text is "Record" or "Tuple" or "struct";
            string wrapper = explicitWrapper ? Current.Text : "Record";
            if (explicitWrapper) index++;
            string? alias = null;
            bool introduce = false;
            NamedAggregateType? expected = null;
            if (Take("<"))
            {
                introduce = Take("infer");
                alias = NamedAggregateIdentifier(typeAlias: true);
                if (alias is "infer" or "Record" or "Tuple" or "Map" or "Set" or "String" or "string"
                    or "Integer" or "Bool" or "Any" or "Unknown" or "void" or "null" or "self"
                    or "List" or "Vector" or "Slice" or "Pair" or "Entry" or "Future" or "Channel")
                    throw Error("E_TYPE_NAME: reserved aggregate alias");
                Expect(">");
                expected = FindNamedAggregateType(alias);
                if (introduce && (expected is not null || scalarDenotations.ContainsKey(alias) ||
                    localTypeScopes.Any(scope => scope.Contains(alias))))
                    throw Error("E_DUPLICATE_TYPE: inferred aggregate alias already declared");
                if (!introduce && expected is not null && expected.Wrapper != wrapper)
                    throw Error("E_AGGREGATE_KIND: incompatible named aggregate");
            }
            string rowName = NamedAggregateIdentifier();
            if (scopes.Any(scope => scope.ContainsKey(rowName)) ||
                aggregateScopes.Any(scope => scope.ContainsKey(rowName)))
                throw Error("Duplicate aggregate binding");
            Expect("=");
            if (Take("infer"))
            {
                if (wrapper != "Record" || alias is null || introduce)
                    throw Error("E_TYPE_INFER_AMBIGUOUS: infer requires Record<T>");
                if (expected is null)
                {
                    if (scopes.Any(scope => scope.ContainsKey(alias)) ||
                        aggregateScopes.Any(scope => scope.ContainsKey(alias)) ||
                        localTypeScopes.Any(scope => scope.Contains(alias)) || alias == rowName)
                        throw Error("E_DUPLICATE_TYPE: inferred aggregate alias collides");
                    introduce = true;
                }
            }
            if (alias is not null && !introduce && expected is null)
                throw Error("E_UNKNOWN_TYPE: missing inferred aggregate alias");
            if (introduce && (alias == rowName || scopes.Any(scope => scope.ContainsKey(alias!)) ||
                aggregateScopes.Any(scope => scope.ContainsKey(alias!))))
                throw Error("E_DUPLICATE_TYPE: inferred aggregate alias collides");
            StaticAggregate? withBase = null;
            if (wrapper == "Record" && index + 1 < tokens.Count && tokens[index + 1].Text == "with")
            {
                string originName = NamedAggregateIdentifier();
                Expect("with");
                withBase = FindAggregate(originName);
                if (withBase is null || withBase.Shape.Kind != ClosedAggregateKind.ReadonlyRecord ||
                    withBase.Wrapper is ("Tuple" or "Pair") || scopes.Any(scope => scope.ContainsKey(originName)) ||
                    withBase.Values.Values.Any(v => v is not StructuredInt and not StructuredBool))
                    throw Error("WITH_BACKEND_UNSUPPORTED: E_RECORD_WITH: requires earlier immutable scalar Record");
                if (Current.Text != "{") throw Error("E_RECORD_WITH: expected braces");
            }
            bool dottedRecord = wrapper == "Record" && Current.Text == "." && index + 1 < tokens.Count && tokens[index + 1].Text == "{";
            if (dottedRecord) Expect(".");
            if (!explicitWrapper && Current.Text == "(")
            {
                if (tokens[index + 1].Text == ")") wrapper = "Tuple";
                else if (tokens[index + 1].Text == ":") { /* explicit marked Record */ }
                else if (tokens[index + 2].Text == ":=")
                    throw Error("E_PAIR_UNSUPPORTED: grouped Pair and Tuple of Pairs require nominal product lowering");
                else if (tokens[index + 2].Text != ":")
                    throw Error("E_RECORD_CONTEXT: inferred parenthesized Record fields require colon");
            }
            string open = wrapper == "struct" || (wrapper == "Record" && Current.Text == "{") ? "{" : "(";
            string close = open == "{" ? "}" : ")";
            Expect(open);
            bool recordMarker = false;
            if (wrapper == "Record" && Current.Text == ":" &&
                index + 1 < tokens.Count && (tokens[index + 1].Text == "," || tokens[index + 1].Text == close))
            {
                Expect(":");
                recordMarker = true;
                if (Take(",") && Current.Text == close)
                    throw Error("E_LITERAL_KIND: empty marked Record cannot have a comma");
            }
            var plan = new ClosedAggregateSpreadPlan(wrapper == "struct"
                ? ClosedAggregateKind.ExactStruct : ClosedAggregateKind.ReadonlyRecord);
            var values = new Dictionary<string, StructuredExpr>(StringComparer.Ordinal);
            var explicitFields = new HashSet<string>(StringComparer.Ordinal);
            var overlap = new HashSet<string>(StringComparer.Ordinal);
            if (withBase is not null)
            {
                plan.AddCheckedSpread(withBase.Shape);
                foreach (var entry in withBase.Values) values.Add(entry.Key, entry.Value);
            }
            int entries = 0;
            if (Current.Text == close && !explicitWrapper && wrapper == "Record" && !recordMarker && !dottedRecord)
                throw Error("E_EMPTY_AGGREGATE: untyped empty braces are ambiguous");
            if (Current.Text == close && wrapper == "struct")
                throw Error("E_EMPTY_AGGREGATE: empty Struct is not admitted in this scalar profile");
            while (Current.Text != close)
            {
                if (++entries > 64) throw Error("AGGREGATE_FIELD_BUDGET");
                if (wrapper == "Record" && open == "{" && Take("."))
                {
                    Expect("."); Expect(".");
                    string originName = NamedAggregateIdentifier();
                    var origin = FindAggregate(originName);
                    if (origin is null || scopes.Any(scope => scope.ContainsKey(originName)) || origin.Shape.Kind != ClosedAggregateKind.ReadonlyRecord ||
                        origin.Wrapper is ("Tuple" or "Pair") || origin.Values.Values.Any(v => v is not StructuredInt and not StructuredBool))
                        throw Error("E_RECORD_SPREAD: requires an earlier constant Record");
                    foreach (var entry in origin.Values)
                    {
                        if (explicitFields.Contains(entry.Key))
                            throw Error("E_RECORD_SPREAD: spread overrides explicit field");
                        if (values.ContainsKey(entry.Key)) overlap.Add(entry.Key);
                        values[entry.Key] = entry.Value;
                    }
                    plan.AddCheckedSpread(origin.Shape);
                    if (values.Count > 64) throw Error("AGGREGATE_FIELD_BUDGET");
                    if (!Take(",") || Current.Text == close) break;
                    continue;
                }
                bool colonCapture = wrapper == "Record" && Take(":");
                int offset = Current.Offset;
                string field = wrapper == "Tuple"
                    ? values.Count.ToString(CultureInfo.InvariantCulture) : NamedAggregateIdentifier();
                bool capture = colonCapture || (recordMarker && (Current.Text == "," || Current.Text == close));
                bool pairEntry = false;
                if (wrapper == "Record" && !capture)
                {
                    if (!explicitWrapper && open == "(")
                    {
                        if (!Take(":"))
                            throw Error("E_LITERAL_KIND: inferred parenthesized Record fields require colon");
                    }
                    else
                    {
                        pairEntry = Take(":=");
                        if (pairEntry && dottedRecord) throw Error("E_LITERAL_KIND: dotted Record Pair storage is unsupported");
                        if (!pairEntry && !Take(":")) Expect("=");
                    }
                }
                else if (wrapper == "struct") Expect(":");
                if (!explicitFields.Add(field)) throw Error("E_DUPLICATE_FIELD: duplicate aggregate field");
                overlap.Remove(field);
                StructuredExpr expr;
                if (capture)
                {
                    var binding = Lookup(field, offset);
                    if (binding.Kind != StructuredBindingKind.Const || !binding.ConstantValue.HasValue ||
                        binding.Type is not (IrValueType.Bool or IrValueType.I64))
                        throw Error("E_RECORD_CAPTURE: requires initialized constexpr scalar binding");
                    long scalar = binding.ConstantValue.Value;
                    expr = binding.Type == IrValueType.Bool
                        ? new StructuredBool(offset, scalar != 0) : new StructuredInt(offset, scalar);
                }
                else expr = Expr(depth + 1);
                if (expr.Type is not (IrValueType.Bool or IrValueType.I64))
                    throw Error("E_TYPE_INFER_AMBIGUOUS: only bool/int constant fields admitted");
                long value;
                try { value = ConstantValue(expr); }
                catch (OverflowException) { throw Error("Aggregate const field overflow"); }
                catch (DivideByZeroException) { throw Error("Aggregate const field division by zero"); }
                plan.AddNamed(field, expr.Type == IrValueType.Bool ? "bool" : "int");
                values[field] = expr.Type == IrValueType.Bool
                    ? new StructuredBool(offset, value != 0) : new StructuredInt(offset, value);
                if (values.Count > 64) throw Error("AGGREGATE_FIELD_BUDGET");
                if (!Take(","))
                {
                    if (pairEntry && !recordMarker && open == "{" && Current.NewlineBefore &&
                        PortableUnicodeIdentifier.IsName(Current.Text)) continue;
                    break;
                }
                if (Current.Text == close) break;
            }
            Expect(close);
            Expect(";");
            if (overlap.Count > 0) throw Error("E_RECORD_SPREAD: unresolved overlapping spreads");
            var shape = plan.InferShape();
            if (!introduce && expected is not null &&
                !shape.Fields.SequenceEqual(expected.Shape.Fields))
                throw Error("E_TYPE_MISMATCH: named aggregate shape differs");
            if (introduce)
            {
                localTypeScopes[^1].Add(alias!);
                namedAggregateScopes[^1].Add(alias!, new NamedAggregateType(wrapper, shape));
            }
            aggregateScopes[^1].Add(rowName, new StaticAggregate(shape,
                new System.Collections.ObjectModel.ReadOnlyDictionary<string, StructuredExpr>(values),
                wrapper));
            return (new StructuredLet(at, "$aggregate_" + aggregateSentinels++, IrValueType.I64,
                new StructuredInt(at, 0), StructuredBindingKind.Const), false);
        }

        // Nonescaping compile-time integer Pair. Keep nominal kind and key
        // metadata; only explicit int projections reach checked scalar CIL.
        private bool StartsLocalPair()
        {
            if (Current.Text != "const" || index + 3 >= tokens.Count) return false;
            if (tokens[index + 1].Text == "Pair" && tokens[index + 2].Text == "<") return true;
            if (tokens[index + 2].Text == ":=") return true;
            return tokens[index + 2].Text == "=" && index + 4 < tokens.Count &&
                (tokens[index + 4].Text == ":=" ||
                 (tokens[index + 3].Text == "Pair" && tokens[index + 4].Text == "."));
        }

        private string PairLiteralKey()
        {
            string text = Current.Text;
            if (text.Length >= 2 && (text[0] is '"' or '\'') && text[^1] == text[0])
            {
                string key = text[1..^1];
                if (key.Any(c => c < ' ' || c > '~' || c == '\\' || c == (char)36))
                    throw Error("E_PAIR_KEY_UNSUPPORTED: plain static string required");
                index++;
                return key;
            }
            return NamedAggregateIdentifier();
        }

        private (StructuredStmt Statement, bool Returns) LocalPair(int depth, int at)
        {
            if (linking is not null || frozenProvider)
                throw Error("E_PAIR_SCOPE_UNSUPPORTED: standalone scalar Pair only");
            Expect("const");
            bool typed = Take("Pair");
            if (typed) { Expect("<"); Expect("int"); Expect(">"); }
            string name = NamedAggregateIdentifier();
            if (scopes.Any(scope => scope.ContainsKey(name)) ||
                aggregateScopes.Any(scope => scope.ContainsKey(name)) ||
                localTypeScopes.Any(scope => scope.Contains(name)))
                throw Error("E_DUPLICATE: duplicate Pair binding");
            string key;
            StructuredExpr payload;
            if (typed)
            {
                Expect("=");
                string origin = NamedAggregateIdentifier();
                var pair = FindAggregate(origin);
                if (pair is null || pair.Wrapper != "Pair" || pair.PairKey is null ||
                    !pair.Values.TryGetValue("value", out var prior) || prior is not StructuredInt)
                    throw Error("E_PAIR_TYPE: expected initialized Pair<int>");
                key = pair.PairKey;
                payload = prior;
            }
            else if (Take(":="))
            {
                key = name;
                payload = Expr(depth + 1);
            }
            else
            {
                Expect("=");
                if (Take("Pair"))
                {
                    Expect("."); Expect("of"); Expect("(");
                    if (Current.Text.Length < 2 || Current.Text[0] is not ('"' or '\''))
                        throw Error("E_PAIR_KEY_TYPE: factory requires a string literal");
                    key = PairLiteralKey();
                    Expect(","); payload = Expr(depth + 1); Expect(")");
                }
                else
                {
                    key = PairLiteralKey();
                    Expect(":="); payload = Expr(depth + 1);
                }
            }
            Expect(";");
            Require(payload, IrValueType.I64, "E_PAIR_TYPE: bounded Pair requires int payload");
            if (!IsCompileTimeScalar(payload))
                throw Error("E_PAIR_CONSTEXPR: const Pair requires proven compile-time value");
            long value;
            try { value = ConstantValue(payload); }
            catch (OverflowException) { throw Error("E_CONST_OVERFLOW: Pair payload overflow"); }
            catch (DivideByZeroException) { throw Error("E_PAIR_CONSTEXPR: division by zero"); }
            var plan = new ClosedAggregateSpreadPlan(ClosedAggregateKind.ReadonlyRecord);
            plan.AddNamed("value", "int");
            var values = new Dictionary<string, StructuredExpr>(StringComparer.Ordinal)
            {
                ["value"] = new StructuredInt(at, value)
            };
            aggregateScopes[^1].Add(name, new StaticAggregate(plan.InferShape(),
                new System.Collections.ObjectModel.ReadOnlyDictionary<string, StructuredExpr>(values),
                "Pair", key));
            return (new StructuredLet(at, "$aggregate_" + aggregateSentinels++, IrValueType.I64,
                new StructuredInt(at, 0), StructuredBindingKind.Const), false);
        }

        // Scalar capture only: no arbitrary RHS, reference payload, runtime
        // aggregate allocation, mutable loan or recursive projection.
        private (StructuredStmt Statement, bool Returns) ScalarDestructureCapture(int at)
        {
            Expect("const");
            string open = Current.Text;
            string kind = open == "(" ? "Tuple" : "Record";
            string close = open == "(" ? ")" : "}";
            Expect(open);
            var names = new List<string>();
            var unique = new HashSet<string>(StringComparer.Ordinal);
            while (Current.Text != close)
            {
                if (names.Count >= 64) throw Error("E_DESTRUCTURE_LIMIT");
                if (Current.Text is "let" or "val" or "mut" or "take" or "borrow" or "copy" or "share")
                    throw Error("E_DESTRUCTURE_POLICY_UNSUPPORTED: scalar readonly const leaves only");
                Take("const");
                string name = NamedAggregateIdentifier();
                if (name == "_" || !unique.Add(name))
                    throw Error("E_DESTRUCTURE_DUPLICATE_OR_DISCARD");
                names.Add(name);
                if (!Take(",")) break;
            }
            Expect(close);
            Expect("as");
            string target = kind;
            if (Current.Text is "Tuple" or "Record" or "Array")
            {
                target = Current.Text;
                index++;
            }
            string capture = NamedAggregateIdentifier();
            if (!unique.Add(capture)) throw Error("E_DESTRUCTURE_DUPLICATE: capture collides with leaf");
            Expect("=");
            string sourceName = NamedAggregateIdentifier();
            Expect(";");
            var source = FindAggregate(sourceName);
            if (source is null || source.Wrapper != kind || scopes.Any(scope => scope.ContainsKey(sourceName)))
                throw Error("E_DESTRUCTURE_KIND: expected initialized " + kind);
            if (target != kind && !(kind == "Tuple" && target == "Record"))
                throw Error("E_DESTRUCTURE_CONVERSION_UNSUPPORTED");
            if ((kind == "Tuple" && names.Count != source.Values.Count) ||
                (names.Count == 0 && source.Values.Count != 0))
                throw Error("E_DESTRUCTURE_ARITY");
            if (source.Values.Values.Any(v => v is not StructuredInt and not StructuredBool))
                throw Error("E_DESTRUCTURE_SOURCE_UNSUPPORTED: constant scalar fields only");
            foreach (var name in unique)
                if (scopes.Any(scope => scope.ContainsKey(name)) ||
                    aggregateScopes.Any(scope => scope.ContainsKey(name)) ||
                    localTypeScopes.Any(scope => scope.Contains(name)) ||
                    namedAggregateScopes.Any(scope => scope.ContainsKey(name)))
                    throw Error("E_DESTRUCTURE_DUPLICATE: " + name);
            var values = new Dictionary<string, StructuredExpr>(StringComparer.Ordinal);
            var writes = new List<StructuredAggregateScalarWrite>();
            var pending = new Dictionary<string, LocalBinding>(StringComparer.Ordinal);
            for (int i = 0; i < names.Count; ++i)
            {
                string name = names[i];
                string key = kind == "Tuple" ? i.ToString(CultureInfo.InvariantCulture) : name;
                if (!source.Values.TryGetValue(key, out var value))
                    throw Error("E_DESTRUCTURE_FIELD: missing field " + key);
                values.Add(name, value);
                pending.Add(name, new LocalBinding(value.Type, StructuredBindingKind.Const, ConstantValue(value)));
                writes.Add(new StructuredAggregateScalarWrite(name, value.Type, value));
            }
            var shape = source.Shape;
            IReadOnlyDictionary<string, StructuredExpr> captured = source.Values;
            if (target != kind)
            {
                var plan = new ClosedAggregateSpreadPlan(ClosedAggregateKind.ReadonlyRecord);
                foreach (var name in names)
                    plan.AddNamed(name, values[name].Type == IrValueType.Bool ? "bool" : "int");
                shape = plan.InferShape();
                captured = new System.Collections.ObjectModel.ReadOnlyDictionary<string, StructuredExpr>(values);
            }
            // Commit all bindings only after checking every path and policy.
            foreach (var entry in pending) scopes[^1].Add(entry.Key, entry.Value);
            aggregateScopes[^1].Add(capture, new StaticAggregate(shape, captured, target));
            if (writes.Count == 0)
                return (new StructuredLet(at, "$aggregate_" + aggregateSentinels++, IrValueType.I64,
                    new StructuredInt(at, 0), StructuredBindingKind.Const), false);
            return (new StructuredAggregateRuntimeLet(at, Array.AsReadOnly(writes.ToArray())), false);
        }

        private (StructuredStmt Statement, bool Returns) Statement(int depth, bool outerElse = false, bool keywordArm = false)
        {
            Budget(depth);
            int at = Current.Offset;
            if (StartsLocalPair()) return LocalPair(depth, at);
            if (Current.Text == "const" && index + 1 < tokens.Count &&
                tokens[index + 1].Text is ("(" or "{"))
                return ScalarDestructureCapture(at);
            if (Current.Text == "const" && index + 1 < tokens.Count && tokens[index + 1].Text == "[")
                throw Error("E_DESTRUCTURE_ARRAY_UNSUPPORTED: checked array capture layout required");
            if (StartsNamedAggregate()) return NamedAggregate(depth, at);
            if (StartsInstance()) return (ReadInstance(at), false);
            if (Current.Text is "class" or "actor" ||
                (Current.Text == "define" && index + 1 < tokens.Count &&
                 (tokens[index + 1].Text is "class" or "actor")))
                throw new FormatException(
                    $"Local class/actor declarations are not permitted; use a local struct/record value type or a top-level nominal type at offset {at}");
            if (Current.Text is "struct" or "record")
            {
                var kind = Current.Text == "struct"
                    ? StructuredLocalTypeKind.Struct
                    : StructuredLocalTypeKind.Record;
                index++;
                int nameAt = Current.Offset;
                string name = Name();
                if (scalarDenotations.ContainsKey(name) || localTypeScopes.Any(scope => scope.Contains(name)))
                    throw new FormatException(
                        $"Duplicate local value type '{name}' at offset {nameAt}");
                Expect("{");
                var fields = new List<StructuredLocalField>();
                var fieldNames = new HashSet<string>(StringComparer.Ordinal);
                while (Current.Text != "}")
                {
                    if (Current.Text.Length == 0)
                        throw Error("Unterminated local value type");
                    if (fields.Count >= MaxLocalTypeFields)
                        throw Error("Local value type field budget exceeded");
                    var fieldType = Type();
                    int fieldAt = Current.Offset;
                    string fieldName = Name();
                    if (!fieldNames.Add(fieldName))
                        throw new FormatException(
                            $"Duplicate local value-type field '{fieldName}' at offset {fieldAt}");
                    fields.Add(new StructuredLocalField(fieldName, fieldType));
                    if (Take(";") || Take(",")) continue;
                    if (Current.Text != "}")
                        throw Error("Expected ',', ';' or '}' after local value-type field");
                }
                Expect("}");
                Take(";");
                localTypeScopes[^1].Add(name);
                return (new StructuredLocalTypeDecl(at, name, kind,
                    Array.AsReadOnly(fields.ToArray())), false);
            }
            // Immutable runtime-valued rows have private scalar SSA snapshots.
            // 'const' retains its compile-time-constant requirement below.
            if (Current.Text == "val" && index + 3 < tokens.Count &&
                tokens[index + 2].Text == "=" &&
                (tokens[index + 3].Text is "infer" or "record"))
            {
                Expect("val");
                int nameAt = Current.Offset;
                string rowName = Name();
                if (scopes.Any(scope => scope.ContainsKey(rowName)) ||
                    aggregateScopes.Any(scope => scope.ContainsKey(rowName)))
                    throw new FormatException($"Duplicate aggregate binding at offset {nameAt}");
                Expect("=");
                Take("infer");
                ClosedAggregateKind aggregateKind;
                if (Take("struct")) aggregateKind = ClosedAggregateKind.ExactStruct;
                else if (Take("record")) aggregateKind = ClosedAggregateKind.ReadonlyRecord;
                else throw Error("val aggregate requires inline struct/record");
                var plan = new ClosedAggregateSpreadPlan(aggregateKind);
                var values = new Dictionary<string, StructuredExpr>(StringComparer.Ordinal);
                var writes = new List<StructuredAggregateScalarWrite>();
                int elements = 0;
                Expect("{");
                while (Current.Text != "}")
                {
                    if (++elements > 1024)
                        throw Error("AGGREGATE_SPREAD_PLAN_BUDGET");
                    if (Current.Text.Length == 0)
                        throw Error("Unterminated runtime aggregate");
                    if (Current.Text == ".")
                    {
                        Expect("."); Expect("."); Expect(".");
                        int sourceAt = Current.Offset;
                        string sourceName = Name();
                        var source = FindAggregate(sourceName);
                        if (source is null)
                            throw new FormatException(
                                $"Aggregate spread requires an immutable earlier row at offset {sourceAt}");
                        if (source.Wrapper is "Tuple" or "Pair") throw Error("Product cannot spread into a named row");
                        plan.AddCheckedSpread(source.Shape);
                        // Iterate canonical checked source shape, never a dynamic dictionary.
                        foreach (var field in source.Shape.Fields)
                        {
                            if (!source.Values.TryGetValue(field.Name, out var projected))
                                throw Error("Aggregate spread source shape mismatch");
                            string place = "$atto_row_" + aggregateSentinels++;
                            writes.Add(new StructuredAggregateScalarWrite(place,
                                projected.Type, projected));
                            values[field.Name] = new StructuredRead(sourceAt, place, projected.Type);
                        }
                    }
                    else
                    {
                        int fieldAt = Current.Offset;
                        string name = Name();
                        Expect(":");
                        var field = Expr(depth + 1);
                        string type = field.Type == IrValueType.Bool ? "bool" : "int";
                        plan.AddNamed(name, type);
                        string place = "$atto_row_" + aggregateSentinels++;
                        writes.Add(new StructuredAggregateScalarWrite(place,
                            field.Type, field));
                        values[name] = new StructuredRead(fieldAt, place, field.Type);
                    }
                    if (!Take(",")) break;
                }
                Expect("}");
                Expect(";");
                var shape = plan.InferShape();
                if (shape.Fields.Count != values.Count)
                    throw Error("Aggregate final runtime field count mismatch");
                foreach (var field in shape.Fields)
                    if (!values.TryGetValue(field.Name, out var projected) ||
                        projected.Type != (field.Type == "bool"
                            ? IrValueType.Bool : IrValueType.I64))
                        throw Error("Aggregate runtime field type mismatch");
                aggregateScopes[^1].Add(rowName, new StaticAggregate(shape,
                    new System.Collections.ObjectModel.ReadOnlyDictionary<string, StructuredExpr>(values)));
                return (new StructuredAggregateRuntimeLet(at,
                    Array.AsReadOnly(writes.ToArray())), false);
            }
            // Experimental constant-only aggregate execution. The full
            // source is typechecked; all scalar fields are compile-time values
            // and every projection is rewritten to a typed scalar literal.
            // The shipping one-function CIL parser remains fail-closed.
            if (Current.Text == "const" &&
                index + 3 < tokens.Count &&
                tokens[index + 2].Text == "=" &&
                (tokens[index + 3].Text is "infer" or "record"))
            {
                index++; // const
                int nameAt = Current.Offset;
                string rowName = Name();
                if (scopes.Any(scope => scope.ContainsKey(rowName)) ||
                    aggregateScopes.Any(scope => scope.ContainsKey(rowName)))
                    throw new FormatException($"Duplicate aggregate binding at offset {nameAt}");
                Expect("=");
                Take("infer");
                ClosedAggregateKind aggregateKind;
                if (Take("struct")) aggregateKind = ClosedAggregateKind.ExactStruct;
                else if (Take("record")) aggregateKind = ClosedAggregateKind.ReadonlyRecord;
                else throw Error("infer requires an inline struct or readonly record");
                var plan = new ClosedAggregateSpreadPlan(aggregateKind);
                var values = new Dictionary<string, StructuredExpr>(StringComparer.Ordinal);
                int elementCount = 0;
                Expect("{");
                while (Current.Text != "}")
                {
                    if (++elementCount > 1024)
                        throw Error("AGGREGATE_SPREAD_PLAN_BUDGET");
                    if (Current.Text.Length == 0) throw Error("Unterminated inferred aggregate");
                    if (Current.Text == ".")
                    {
                        Expect("."); Expect("."); Expect(".");
                        int offset = Current.Offset;
                        string sourceName = Name();
                        var origin = FindAggregate(sourceName);
                        if (origin is null)
                            throw new FormatException(
                                $"Aggregate spread requires a previous immutable closed local at offset {offset}");
                        if (origin.Wrapper is "Tuple" or "Pair")
                            throw Error("Product cannot spread into a named row");
                        // A const value requires every spread field to be a
                        // compile-time scalar. A runtime val row may only be
                        // spread into another runtime val aggregate.
                        if (origin.Values.Values.Any(field =>
                            field is not StructuredInt and not StructuredBool))
                            throw Error("const aggregate spread requires compile-time constant source");
                        plan.AddCheckedSpread(origin.Shape);
                        foreach (var field in origin.Values)
                            values[field.Key] = field.Value;
                    }
                    else
                    {
                        int offset = Current.Offset;
                        string fieldName = Name();
                        Expect(":");
                        var expr = Expr(depth + 1);
                        long constant;
                        try { constant = ConstantValue(expr); }
                        catch (OverflowException)
                        {
                            throw new FormatException(
                                $"Aggregate const field overflow at offset {offset}");
                        }
                        catch (DivideByZeroException)
                        {
                            throw new FormatException($"Aggregate const field division by zero at offset {offset}");
                        }
                        string fieldType = expr.Type == IrValueType.Bool ? "bool" : "int";
                        plan.AddNamed(fieldName, fieldType);
                        values[fieldName] = expr.Type == IrValueType.Bool
                            ? new StructuredBool(offset, constant != 0)
                            : new StructuredInt(offset, constant);
                    }
                    if (!Take(",")) break;
                }
                Expect("}");
                Expect(";");
                var shape = plan.InferShape();
                if (shape.Fields.Count != values.Count)
                    throw Error("Aggregate final field count differs from checked shape");
                foreach (var field in shape.Fields)
                {
                    if (!values.TryGetValue(field.Name, out var actual) ||
                        (field.Type == "bool" ? IrValueType.Bool : IrValueType.I64) != actual.Type)
                        throw Error("Aggregate inferred field type mismatch");
                }
                aggregateScopes[^1].Add(rowName, new StaticAggregate(shape,
                    new System.Collections.ObjectModel.ReadOnlyDictionary<string,StructuredExpr>(
                        values)));
                // No runtime aggregate object exists in this restricted slice.
                // Emit a compiler-private inert local so CFG ordering remains
                // structural; it cannot be referenced by source identifiers.
                var placeholder = "$aggregate_" + aggregateSentinels++;
                return (new StructuredLet(at, placeholder, IrValueType.I64,
                    new StructuredInt(at, 0), StructuredBindingKind.Const), false);
            }
            if (Take("guard"))
            {
                // Both forms use the exact same checked CFG and type rules.
                // A successful guard falls through; a failed one must exit.
                var condition = Expr(depth + 1);
                Require(condition, IrValueType.Bool, "E_GUARD: condition must be bool");
                // The comma-separated contract is left-to-right and lazy.
                // The existing LogicalAnd CFG lowers RHS into a guarded
                // branch; never eagerly evaluate an unproven later test.
                while (Take(","))
                {
                    var next = Expr(depth + 1);
                    Require(next, IrValueType.Bool, "E_GUARD: each condition must be bool");
                    condition = CheckedBinary(at, StructuredOperator.LogicalAnd,
                        condition, next, IrValueType.Bool);
                }
                var inverted = CheckedBinary(at, StructuredOperator.EqualBool,
                    condition, new StructuredBool(at, false), IrValueType.Bool);
                IReadOnlyList<StructuredStmt> failure;
                bool returns;
                // Guard failure explicitly targets the callable, unlike ordinary
                // task and match-arm returns. The verified scalar/tagged CFG
                // has no admitted defer or resource-loan cleanup to skip.
                var previousLocalReturn = localReturn;
                localReturn = null;
                guardFailureDepth++;
                try
                {
                    if (Current.Text == "{")
                    {
                        (failure, returns) = Block(depth + 1);
                        if (!outerElse && Current.Text == "else")
                            throw Error("E_GUARD: a brace guard cannot also have an else/end arm");
                    }
                    else if (Take("else"))
                        (failure, returns) = GuardKeywordArm(depth + 1);
                    else
                        throw Error("E_GUARD: expected '{ ... }' or 'else ... end'");
                }
                finally
                {
                    guardFailureDepth--;
                    localReturn = previousLocalReturn;
                }
                if (!returns) throw Error("E_GUARD: failure block must return on every path");
                // A guard does not itself terminate the success continuation.
                return (new StructuredIf(at, inverted, failure, null), false);
            }
            if (Current.Text is ("^?" or "return?" or "^?=" or "return?="))
                return ConditionalScalarReturn(depth, at);
            if (Take("return") || Take("^"))
            {
                if (localReturn is { } scope) return (ReadLocalExit(at, depth, scope), true);
                if (activeReturnType == IrValueType.Void)
                {
                    Take("void");
                    if (Current.Text != ";")
                        throw Error("RETURN_VOID_VALUE: void function cannot return a value");
                    Expect(";");
                    return (new StructuredReturnVoid(at), true);
                }
                if (Current.Text == ";")
                    throw Error("RETURN_VALUE_REQUIRED: non-void function requires a value");
                var value = ExpectedExpr(depth + 1, activeReturnType);
                Require(value, activeReturnType,
                    "Return value does not match function result type");
                Expect(";");
                return (new StructuredReturn(at, value), true);
            }
            // An unqualified 'mut' is neither a declaration kind nor an
            // implicit 'const mut'. Keep this error distinct from syntax
            // errors and from the unsupported owned const-mut lowering.
            if (Current.Text == "mut")
                throw new FormatException(
                    $"E_MUT_QUALIFIER: bare mut needs const, val or let at offset {Current.Offset}");
            if (Current.Text is "throw" or "throw!" or "panic" or "panic!" or "raise" or "raise!")
            {
                if (guardFailureDepth != 0)
                    throw Error("E_GUARD: exceptional exit does not replace a guard return");
                var effect = Current.Text switch
                {
                    "throw" or "throw!" => CfgGuestEffect.Throw,
                    "panic" or "panic!" => CfgGuestEffect.Panic,
                    _ => CfgGuestEffect.Raise
                };
                index++;
                var value = Expr(depth + 1);
                Require(value, IrValueType.GuestError, $"{effect.ToString().ToLowerInvariant()} requires Error");
                Expect(";");
                return (new StructuredSignal(at, value, effect), true);
            }
            if (Current.Text == "defer" && lexicalDeferScope == scopes.Count &&
                inlineTaskDepth == 1 && trapOperandDepth == 1 && guardFailureDepth == 0)
            {
                index++;
                if (Current.Text is "stdio" or "process")
                {
                    if (!allowDeferredStdout)
                        throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: E_PERMISSION: deferred stdout requires explicit host compile grant");
                    string receiver = Current.Text;
                    // Never reinterpret a lexical binding as a privileged process endpoint.
                    if (scopes.Any(scope => scope.ContainsKey(receiver)) ||
                        aggregateScopes.Any(scope => scope.ContainsKey(receiver)) ||
                        localTypeScopes.Any(scope => scope.Contains(receiver)) ||
                        namedAggregateScopes.Any(scope => scope.ContainsKey(receiver)) ||
                        visible.ContainsKey(receiver) || frozenNamespaceBindings.ContainsKey(receiver) ||
                        scalarDenotations.ContainsKey(receiver) || scalarGenericParameters.ContainsKey(receiver))
                        throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: deferred stdout requires an unshadowed endpoint");
                    bool processStdout = Current.Text == "process";
                    Expect(processStdout ? "process" : "stdio"); Expect("."); Expect(processStdout ? "stdout" : "out"); Expect("."); Expect("write"); Expect("(");
                    string literal = ErrorMessage();
                    if (literal.Length > 256 || literal.Any(ch => ch < ' ' || ch > '~'))
                        throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: deferred stdout slice accepts bounded printable ASCII literals");
                    Expect(")"); Expect(";");
                    return (new StructuredLexicalDefer(at, new StructuredStmt[] { new StructuredDeferredStdout(at, literal) }), false);
                }
                // Both forms share one root-registration ledger. A block is
                // an ordered group, not multiple independent registrations.
                if (Current.Text == "{")
                {
                    var (statements, blockTerminal) = Block(depth + 1);
                    if (blockTerminal || statements.Count == 0 || statements.Count > 16 ||
                        statements.Any(stmt => stmt is not StructuredSet set || !TrapInlinePure(set.Value)))
                        throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: block must contain only nonthrowing scalar assignments");
                    Take(";");
                    return (new StructuredLexicalDefer(at, statements.Cast<StructuredSet>().ToArray()), false);
                }
                if (index + 1 >= tokens.Count || tokens[index + 1].Text != "=")
                    throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: expected nonthrowing scalar assignment");
                var (cleanup, terminal) = Statement(depth + 1);
                if (terminal || cleanup is not StructuredSet set || !TrapInlinePure(set.Value))
                    throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: expected nonthrowing scalar assignment");
                return (new StructuredLexicalDefer(at, new[] { set }), false);
            }
            if ((localReturn is not null || guardFailureDepth != 0) && Current.Text is ("defer" or "using"))
                throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: resource cleanup requires a verified unwind continuation");
            // The scalar/tagged CFG has no cleanup registration or recovery
            // continuation ABI. Never treat a pipeline as a delayed call or
            // accept a factory whose callback would be discarded.
            if (Current.Text is ("defer" or "recover"))
                throw Error("E_LEXICAL_CLEANUP_UNSUPPORTED: defer/recover requires checked registration, capture lifetime and unwind lowering");
            if (Take("try"))
            {
                if (localReturn is not null)
                    throw Error("E_LOCAL_TRY_RETURN_UNSUPPORTED: try/catch return requires a lexical continuation");
                if (activeReturnType != IrValueType.I64)
                    throw Error("Native Error catch v1 supports only int-returning functions");
                Expect("{");
                Expect("return");
                var protectedValue = Expr(depth + 1);
                Require(protectedValue, IrValueType.I64,
                    "Protected Error catch return must be int");
                Expect(";");
                Expect("}");
                Expect("catch");
                Expect("(");
                int bindingAt = Current.Offset;
                string catchBinding = Name();
                if (scopes.Any(scope => scope.ContainsKey(catchBinding)))
                    throw new FormatException(
                        $"Error catch catchBinding '{catchBinding}' shadows local at offset {bindingAt}");
                Expect(")");
                Expect("{");

                string? typeTest = null;
                long matchValue;
                long? fallbackValue;
                if (Take("if"))
                {
                    if (Name() != catchBinding)
                        throw Error("Error type test must use catch catchBinding");
                    Expect("is");
                    Expect("type");
                    // Inspect the nominal type token before declaration-name validation.
                    // Error is compiler-owned, but here it is a type use, not a declaration.
                    if (Current.Text != "ArithmeticOverflowError")
                        throw Error("Error catch v1 supports only ArithmeticOverflowError");
                    typeTest = Current.Text;
                    Expect("ArithmeticOverflowError");
                    Expect("{");
                    Expect("return");
                    var matched = Expr(depth + 1);
                    matchValue = CatchReturnLiteral(matched, "Error type-match return must be integer literal");
                    Expect(";");
                    Expect("}");
                    Expect("else");
                    Expect("{");
                    // A nonmatching error propagates. Never erase an explicit return.
                    if (!Take("throw!")) Expect("throw");
                    if (Name() != catchBinding)
                        throw Error("Error mismatch must rethrow the caught binding");
                    fallbackValue = null;
                    Expect(";");
                    Expect("}");
                    Take("fi");
                }
                else
                {
                    Expect("return");
                    var handled = Expr(depth + 1);
                    matchValue = CatchReturnLiteral(handled, "Error catch v1 handler must be integer literal");
                    fallbackValue = matchValue;
                    Expect(";");
                }
                Expect("}");
                Expect("finally");
                Expect("{");
                if (Current.Text != "}")
                    throw Error("Error catch v1 requires empty finally");
                Expect("}");
                return (new StructuredOverflowCatchReturn(
                    at, protectedValue, typeTest, matchValue, fallbackValue), true);
            }
            if ((Current.Text is "let" or "val" or "const" or "@") || StartsScalarTypeFirst())
            {
                bool sigil = Current.Text == "@";
                // Type-first scalar locals are exactly const. All ordinary
                // scalar const forms permit eager, once-only runtime initialization.
                bool typeFirstImmutable = StartsScalarTypeFirst();
                StructuredBindingKind kind = typeFirstImmutable
                    ? StructuredBindingKind.Const
                    : Current.Text switch
                    {
                        "let" => StructuredBindingKind.Let,
                        "val" => StructuredBindingKind.Val,
                        _ => StructuredBindingKind.Const
                    };
                // Local const mut and val share one fixed-binding representation.
                if (!typeFirstImmutable && kind == StructuredBindingKind.Const &&
                    index + 1 < tokens.Count && tokens[index + 1].Text == "mut")
                {
                    kind = StructuredBindingKind.Val;
                    index++; // ordinary explicit-qualifier branch consumes mut
                }

                if (!typeFirstImmutable && Current.Text == "val" &&
                    index + 1 < tokens.Count && tokens[index + 1].Text == "mut")
                {
                    index++;
                    Console.Error.WriteLine($"warning[redundant_mut] offset={Current.Offset}: 'val' already implies mutable contents");
                }

                bool annotated;
                IrValueType type = IrValueType.I64;
                string name;
                int nameAt;
                if (typeFirstImmutable)
                {
                    annotated = true;
                    type = Type();
                    if (Take("@"))
                    {
                        sigil = true;
                        if (Take("mut")) kind = StructuredBindingKind.Val;
                    }
                    nameAt = Current.Offset;
                    name = Name();
                }
                else
                {
                    index++;
                    // Canonical explicit mutable scalar local. Do not admit
                    // inferred or aggregate mut qualifiers through this lane.
                    if (kind == StructuredBindingKind.Let && Take("mut") &&
                        Current.Text is not ("int" or "bool"))
                        throw Error("E_MUT_LOCAL_SCALAR_ONLY: explicit mut local requires int or bool");
                    // Prefix forms admit const int x=e, const x:int=e, const x=e.
                    // A declaration's type is a check; it is not a cast.
                    annotated = StartsScalarTypeFirst() || Current.Text is "Option" or "Array" or "Result" or "Error";
                    if (annotated)
                    {
                        type = Type();
                        nameAt = Current.Offset;
                        name = Name();
                    }
                    else
                    {
                        nameAt = Current.Offset;
                        name = Name();
                        if (Take(":") || Take("as"))
                        {
                            type = Type();
                            annotated = true;
                        }
                    }
                }
                // Root scalar let-over-let only. Preserve parameter, capability,
                // aggregate, task and nested-scope admission restrictions.
                bool shadow = scopes[^1].TryGetValue(name, out var previous) &&
                    previous.Kind == StructuredBindingKind.Let &&
                    kind == StructuredBindingKind.Let && depth == 1 &&
                    !commaBindingTerminator && inlineValueBindingFloor is null &&
                    previous.Type is (IrValueType.I64 or IrValueType.Bool) &&
                    !tokens.Any(token => token.Text is "task" or "sync" or "await");
                if ((!shadow && scopes.Any(scope => scope.ContainsKey(name))) ||
                    aggregateScopes.Any(scope => scope.ContainsKey(name)))
                    throw new FormatException($"Duplicate local binding at offset {nameAt}");
                bool transfer = TakeBindingArrow();
                if (transfer && kind != StructuredBindingKind.Let)
                    throw Error("E_OWNERSHIP: transfer arrow requires explicit let");
                if (!transfer) Expect("=");
                // Only complete unconditional statement values publish
                // writes. Conditional expression joins remain fail-closed.
                var initializer = ReadStatementValue(depth + 1, annotated ? type : null,
                    allowWriteback: !transfer && kind != StructuredBindingKind.Const && !commaBindingTerminator);
                if (transfer) RequireBindingTransferScalar(initializer);
                if (annotated)
                    Require(initializer, type, "Local initializer has wrong type");
                else
                    type = initializer.Type; // No i64 fallback for bool or unsupported types.
                if (sigil && type is not (IrValueType.I64 or IrValueType.Bool))
                    throw Error("E_SIGIL_SCALAR_ONLY: this sigil profile supports int and bool");
                if (type == IrValueType.FixedArrayI64 && kind != StructuredBindingKind.Val)
                    throw Error("E_ARRAY_IMMUTABLE_ONLY: fixed Array<int> requires val; mutable borrow, resize and const folding are unsupported");
                long? constantValue = null;
                // Any const Option<int> fails closed, not only scalar-shaped initializers.
                if (kind == StructuredBindingKind.Const && type is not (IrValueType.I64 or IrValueType.Bool))
                    throw new FormatException(
                        $"E_OPTION_CONST_UNSUPPORTED: non-scalar const folding needs a typed proof at offset {at}");
                // Local const v2: fixed runtime binding regardless of type
                // annotation position. Proven scalar literals may still fold;
                // checked calls and runtime reads remain ordinary initializers.
                if (kind == StructuredBindingKind.Const && IsCompileTimeScalar(initializer))
                {
                    try { constantValue = ConstantValue(initializer); }
                    catch (OverflowException)
                    {
                        throw new FormatException(
                            $"E_CONST_OVERFLOW: compile-time const overflow at offset {initializer.Offset}");
                    }
                    catch (DivideByZeroException)
                    {
                        throw new FormatException($"Compile-time const division by zero at offset {initializer.Offset}");
                    }
                    initializer = type == IrValueType.Bool
                        ? new StructuredBool(initializer.Offset, constantValue.Value != 0)
                        : new StructuredInt(initializer.Offset, constantValue.Value);
                }
                if (!commaBindingTerminator || Current.Text != ",") Expect(";");
                // Bind only after checking initializer (no self-reference).
                if (shadow && type is not (IrValueType.I64 or IrValueType.Bool))
                    throw new FormatException($"Unsupported scalar let shadow at offset {nameAt}");
                // Source cannot spell '$'; offsets uniquely identify declarations
                // within this source. Preserve the old SSA name for earlier reads.
                string storage = shadow ? "$let_shadow_" + nameAt.ToString(CultureInfo.InvariantCulture) : name;
                var local = new LocalBinding(type, kind, constantValue, storage);
                if (shadow) scopes[^1][name] = local;
                else scopes[^1].Add(name, local);
                return (new StructuredLet(at, storage, type, initializer, kind), false);
            }
            bool explicitDo = Take("do");
            if (Current.Text is "if" or "ifnot" or "unless")
            {
                // All three forms use the same typed CFG. Negation is checked
                // boolean equality to false, never arithmetic minus or truthiness.
                bool inverted = Current.Text != "if";
                index++;
                var condition = Expr(depth + 1);
                Require(condition, IrValueType.Bool, "If condition must be bool");
                if (inverted)
                    condition = CheckedBinary(at, StructuredOperator.EqualBool,
                        condition, new StructuredBool(at, false), IrValueType.Bool);
                // Preserve the legacy '; do ... fi' and brace spellings;
                // canonical 'then ... fi' may omit its optional semicolon.
                bool semicolon = Take(";");
                bool delimited = Take("then");
                if (strictConditionals && (semicolon || (delimited && !explicitDo)))
                    throw Error("E_CONDITIONAL_STATEMENT: use 'do if' (or do ifnot/unless) with then/fi, or a brace statement");
                if (explicitDo && !delimited)
                    throw Error("do if/ifnot/unless requires 'then'");
                // Suffix do is first-class in strict and migration profiles.
                bool suffixDo = false;
                if (!explicitDo && !delimited && !semicolon)
                    delimited = suffixDo = Take("do");
                // Preserve modern-main legacy if/ifnot/unless ... then ...
                // imperative acceptance; a separate spec migration must not
                // silently break older compiled source.
                if (semicolon && !delimited)
                {
                    Expect("do");
                    delimited = suffixDo = true;
                }
                if (delimited) return ReadKeywordIf(at, condition, suffixDo, depth);
                var (yes, yesReturns) = Block(depth + 1);
                IReadOnlyList<StructuredStmt>? no = null;
                bool noReturns = false;
                // A completed brace arm leaves an enclosing keyword else/fi
                // untouched. A braced else must itself begin with a brace.
                if ((!keywordArm ||
                        (index + 1 < tokens.Count && tokens[index + 1].Text == "{")) && Take("else"))
                    (no, noReturns) = Block(depth + 1);
                if (!keywordArm && Take("fi") && strictConditionals)
                    throw Error("E_CONDITIONAL_STATEMENT: brace statements must not end with fi"); // Legacy entry points retain the optional fi.
                return (new StructuredIf(at, condition, yes, no),
                    yesReturns && noReturns);
            }
            if (Current.Text == "rt" && tokens[index + 1].Text == "cooperate")
            {
                if (inlineTaskDepth == 0)
                    throw Error("E_COOPERATE_CONTEXT: this profile admits same-thread cooperation inside sync task");
                index += 2;
                Expect(";");
                return (new StructuredInlineCooperate(at), false);
            }
            if (explicitDo && Take("sync"))
            {
                Expect("task");
                var task = ReadInlineTask(depth + 1, imperative: true);
                Take(";");
                return (new StructuredDoSyncTask(at, task), task.ExitsScope);
            }
            if (Take("switch"))
            {
                if (guardFailureDepth != 0)
                    throw Error("E_GUARD: switch inside failure arm requires verified callable-return analysis");
                var switched = ReadScalarSwitch(depth + 1, explicitDo);
                Take(";");
                return (new StructuredDoMatch(at, switched), !switched.Completes);
            }
            if (explicitDo && Current.Text == "match")
            {
                if (guardFailureDepth != 0)
                    throw Error("E_GUARD: imperative match inside a failure arm requires verified callable-return analysis");
                Expect("match");
                var match = ReadMatch(depth + 1, imperative: true);
                return (new StructuredDoMatch(at, match), !match.Completes);
            }
            if (Current.Text == "match")
                throw Error("MATCH_VALUE_REQUIRED: use match as a value or do match as a statement");
            if (explicitDo)
                throw Error("Expected if, ifnot, unless, match or sync task after 'do'");
            if (AtSyncTask())
                throw Error("E_SYNTAX: a standalone sync task requires do");
            if (Take("break"))
            {
                // The existing block terminal flag includes loop transfers.
                // They cannot prove a callable return for a guard failure.
                if (guardFailureDepth != 0)
                    throw Error("E_GUARD: loop transfer does not replace a guard return");
                // A loop opened inside the current lexical scope owns its
                // break/continue edges. Never jump to a pre-existing outer loop.
                if (localReturn is { } lexical && loopDepth <= lexical.LoopFloor)
                    throw Error(lexical.Diagnostic == "MATCH_VOID_ARM"
                        ? "E_MATCH_LOOP_TRANSFER_UNSUPPORTED: lexical match exit needs a verified join"
                        : "E_SYNC_TASK_LOOP_TRANSFER_UNSUPPORTED: loop transfer needs a verified lexical continuation");
                if (loopDepth == 0) throw Error("break requires an enclosing loop");
                Expect(";");
                return (new StructuredBreak(at), true);
            }
            if (Take("continue"))
            {
                // The existing block terminal flag includes loop transfers.
                // They cannot prove a callable return for a guard failure.
                if (guardFailureDepth != 0)
                    throw Error("E_GUARD: loop transfer does not replace a guard return");
                // A loop opened inside the current lexical scope owns its
                // break/continue edges. Never jump to a pre-existing outer loop.
                if (localReturn is { } lexical && loopDepth <= lexical.LoopFloor)
                    throw Error(lexical.Diagnostic == "MATCH_VOID_ARM"
                        ? "E_MATCH_LOOP_TRANSFER_UNSUPPORTED: lexical match exit needs a verified join"
                        : "E_SYNC_TASK_LOOP_TRANSFER_UNSUPPORTED: loop transfer needs a verified lexical continuation");
                if (loopDepth == 0) throw Error("continue requires an enclosing loop");
                Expect(";");
                return (new StructuredContinue(at), true);
            }
            if (Take("for"))
            {
                // First bounded slice: one scalar local or explicit existing-local
                // initializer; mandatory bool predicate and explicit scalar update.
                // The loop scope is independent of the body scope.
                bool parenthesized = Take("(");
                scopes.Add(new Dictionary<string, LocalBinding>(StringComparer.Ordinal));
                localTypeScopes.Add(new HashSet<string>(StringComparer.Ordinal));
                aggregateScopes.Add(new Dictionary<string, StaticAggregate>(StringComparer.Ordinal));
                namedAggregateScopes.Add(new Dictionary<string, NamedAggregateType>(StringComparer.Ordinal));
                try
                {
                    StructuredStmt? initializer = null;
                    if (Take(";")) { }
                    else if (Current.Text == "let")
                    {
                        var (decl, _) = Statement(depth + 1);
                        if (decl is not StructuredLet { ValueType: IrValueType.I64 or IrValueType.Bool })
                            throw Error("E_FOR_SCALAR_ONLY: expected scalar let initializer");
                        initializer = decl;
                    }
                    else
                    {
                        initializer = ReadLocalUpdate(depth + 1, Current.Offset, true);
                        Expect(";");
                    }
                    var condition = Expr(depth + 1);
                    Require(condition, IrValueType.Bool, "For condition must be bool");
                    Expect(";");
                    var update = ReadLocalUpdate(depth + 1, Current.Offset, true);
                    if (parenthesized) Expect(")");
                    if (loopDepth >= MaxDepth) throw Error("Loop nesting limit exceeded");
                    loopDepth++;
                    IReadOnlyList<StructuredStmt> body;
                    try { (body, _) = Block(depth + 1); }
                    finally { loopDepth--; }
                    return (new StructuredWhile(at, condition, body, initializer, update), false);
                }
                finally
                {
                    scopes.RemoveAt(scopes.Count - 1);
                    localTypeScopes.RemoveAt(localTypeScopes.Count - 1);
                    aggregateScopes.RemoveAt(aggregateScopes.Count - 1);
                    namedAggregateScopes.RemoveAt(namedAggregateScopes.Count - 1);
                }
            }
            if (Take("while") || Take("loop"))
            {
                bool unconditional = tokens[index - 1].Text == "loop";
                StructuredExpr condition = new StructuredBool(at, true);
                if (!unconditional)
                {
                    condition = Expr(depth + 1);
                    Require(condition, IrValueType.Bool, "While condition must be bool");
                }
                if (loopDepth >= MaxDepth) throw Error("Loop nesting limit exceeded");
                loopDepth++;
                IReadOnlyList<StructuredStmt> body;
                try
                {
                    // The canonical while ... do ... done spelling shares the
                    // exact braced-loop scope, statement budget and typed CFG.
                    // Do not expand the unconditional loop or for grammar here.
                    (body, _) = !unconditional && Current.Text == "do"
                        ? Block(depth + 1, "do", "done")
                        : Block(depth + 1);
                }
                finally { loopDepth--; }
                // Even a constant-true loop is not accepted as a return proof.
                return (new StructuredWhile(at, condition, body), false);
            }
            if (ReadCallStatement(depth, at) is { } called) return (called, false);
            var assignment = ReadLocalUpdate(depth, at, false);
            Expect(";");
            return (assignment, false);
        }

        // Contextual contiguous ownership arrow; no changes to comparison lexing.
        private bool TakeBindingArrow()
        {
            if (Take("<-")) return true;
            if (Current.Text != "<" || index + 1 >= tokens.Count ||
                tokens[index + 1].Text != "-" ||
                Current.Offset + 1 != tokens[index + 1].Offset) return false;
            index += 2;
            return true;
        }

        private void RequireBindingTransferScalar(StructuredExpr value)
        {
            if (value.Type is not (IrValueType.I64 or IrValueType.Bool))
                throw Error("E_OWNERSHIP: transfer of non-scalar storage requires lifecycle qualification");
        }

        private StructuredSet ReadLocalUpdate(int depth, int at, bool forHeader)
        {
            // Contextual explicit update, using existing typed local authority.
            bool Pair(string a, string b)
            {
                if (index + 1 >= tokens.Count || Current.Text != a ||
                    tokens[index + 1].Text != b ||
                    Current.Offset + a.Length != tokens[index + 1].Offset) return false;
                index += 2;
                return true;
            }
            bool explicitSet = Current.Text == "set" && index + 1 < tokens.Count &&
                tokens[index + 1].Text is { Length: > 0 } following &&
                (Alpha(following[0]) || following[0] == '_' || following is "!" or "+" or "-");
            if (forHeader && !explicitSet) throw Error("E_EXPLICIT_REBIND: for clause requires set");
            bool wrapped = false, increment = false, bang = false;
            StructuredOperator? compound = null;
            if (explicitSet)
            {
                index++;
                bang = Take("!");
                if (bang) wrapped = Take("(");
                if (Pair("+", "+")) { compound = StructuredOperator.Add; increment = true; }
                else if (Pair("-", "-")) { compound = StructuredOperator.Subtract; increment = true; }
            }
            int variableAt = Current.Offset;
            string variable = Name();
            var binding = Lookup(variable, variableAt);
            if (binding.Kind != StructuredBindingKind.Let)
                throw new FormatException(
                    $"E_IMMUTABLE_REBIND: Cannot reassign {binding.Kind.ToString().ToLowerInvariant()} binding '{variable}' at offset {variableAt}");
            if (inlineValueBindingFloor is int floor && scopes.Take(floor).Any(scope => scope.ContainsKey(variable)))
                throw Error("E_SYNC_TASK_WRITEBACK_UNSUPPORTED: value-context sync task cannot yet assign a surrounding local");
            if (!increment && explicitSet)
            {
                if (Pair("+", "+")) { compound = StructuredOperator.Add; increment = true; }
                else if (Pair("-", "-")) { compound = StructuredOperator.Subtract; increment = true; }
                else if (Pair("+", "=")) compound = StructuredOperator.Add;
                else if (Pair("-", "=")) compound = StructuredOperator.Subtract;
                else if (Pair("*", "=")) compound = StructuredOperator.Multiply;
                // The lexer retains comparison tokens <= and >=. Match the
                // three contiguous tokens only in the explicit update clause,
                // never by rewriting comparisons or stream operators.
                else if (Current.Text is "<" or ">" &&
                    AdjacentTokenAt(index + 1, Current.Text) &&
                    AdjacentTokenAt(index + 2, Current.Text + "="))
                {
                    compound = Current.Text == "<" ? StructuredOperator.ShiftLeft
                        : StructuredOperator.ShiftRightLogical;
                    index += 3;
                }
                else if (Pair("ashr", "=")) compound = StructuredOperator.ShiftRightArithmetic;
            }
            if (!increment && compound is null && Take("^^=")) compound = StructuredOperator.BitXor;
            bool transfer = !increment && compound is null && TakeBindingArrow();
            if (transfer && (!explicitSet || bang))
                throw Error("E_OWNERSHIP: transfer arrow requires plain set statement");
            if (compound is null && !transfer)
            {
                if (!bang && Current.Text == "=") throw Error(AssignNeedsArrow(variable));
                Expect("=");
            }
            if (compound is not null && binding.Type != IrValueType.I64)
                throw Error(compound == StructuredOperator.BitXor
                    ? "Compound XOR requires a mutable int local"
                    : "Compound update requires a mutable int local");
            // A compound RHS must not acquire complete-statement writeback permission.
            if (forHeader && binding.Type is not (IrValueType.I64 or IrValueType.Bool))
                throw Error("E_FOR_SCALAR_ONLY: expected scalar update");
            StructuredExpr assigned = increment ? new StructuredInt(variableAt, 1) :
                forHeader ? Expr(depth + 1) : ReadStatementValue(depth + 1, binding.Type, allowWriteback: compound is null);
            if (transfer)
            {
                // An Option<int> local is a pair of scalars, so `set` copies it too.
                if (assigned.Type != IrValueType.OptionI64) RequireBindingTransferScalar(assigned);
                // Reads carry the resolved storage identity, including scalar let shadows.
                if (assigned is StructuredRead read && read.Name == (binding.StorageName ?? variable))
                    throw Error("E_OWNERSHIP: cannot transfer a binding into itself");
            }
            Require(assigned, binding.Type, "Assignment has wrong type");
            if (compound is { } op)
                assigned = CheckedBinary(variableAt, op,
                    new StructuredRead(variableAt, binding.StorageName ?? variable, IrValueType.I64), assigned, IrValueType.I64);
            if (wrapped) Expect(")");
            return new StructuredSet(at, binding.StorageName ?? variable, assigned);
        }
        // The compatibility spelling remains a contextual type name. A value
        // named boolean followed by = or : retains its existing interpretation.
        private bool StartsScalarTypeFirst() => Current.Text is "int" or "bool" ||
            ((Current.Text == "boolean" || scalarDenotations.ContainsKey(Current.Text) ||
              Current.Text == "String" && linking?.AllowsHostedText == true) && index + 1 < tokens.Count &&
             tokens[index + 1].Text is { Length: > 0 } next &&
             PortableUnicodeIdentifier.StartWidth(next, 0) != 0);

        private IrValueType Type()
        {
            if (linking?.AllowsHostedText == true && Take("String"))
            {
                CoreTypeRegistry.RequireProfile("String", CoreTypeRegistry.Profile.Hosted);
                return IrValueType.GuestText;
            }
            if (scalarDenotations.TryGetValue(Current.Text, out var denoted))
            {
                index++;
                if (Current.Text is "?" or "<" or "|" or "[")
                    throw Error("E_DENOTE_RHS_UNSUPPORTED: compound denotation use requires full type lowering");
                return denoted;
            }
            if (Current.Text == "Error" && linking is null)
            {
                CoreTypeRegistry.Require("Error", 0);
                index++;
                return IrValueType.GuestError;
            }
            if (linking is null && Take("Result"))
            {
                CoreTypeRegistry.Require("Result", 2);
                // Parse before erasure, so a disallowed error type or payload
                // cannot accidentally select an existing generated ABI.
                Expect("<");
                if (Current.Text is not ("int" or "Option"))
                    throw Error("E_RESULT_PAYLOAD_ABI_UNSUPPORTED: expected int or Option<int>");
                var payload = Type();
                Expect(",");
                IrValueType result;
                if (Take("Error")) result = GuestResultTypes.Wrap(payload);
                else if (payload == IrValueType.I64 && (Take("String") || Take("string")))
                {
                    result = IrValueType.ResultI64Text;
                    if (Take("|"))
                    {
                        Expect("Error");
                        result = IrValueType.ResultI64TextOrError;
                    }
                }
                else throw Error("E_RESULT_ERROR_ABI_UNSUPPORTED: expected Error or a supported String error");
                Expect(">");
                if (payload is not (IrValueType.I64 or IrValueType.OptionI64))
                    throw Error("E_RESULT_PAYLOAD_ABI_UNSUPPORTED: expected int or Option<int>");
                return result;
            }
            // Every builtin type lookup is checked against the canonical
            // registry before backend-specific AST/SSA admission. A catalog
            // entry alone never grants a backend lowering.
            if (Current.Text is { Length: > 0 } typeName &&
                CoreTypeRegistry.Lookup(typeName) is { Kind: CoreTypeRegistry.Kind.Type } typeInfo &&
                !typeInfo.IsExecutableInStructuredNet)
                throw new FormatException(
                    $"E_CORE_TYPE_LOWERING_UNSUPPORTED: {typeInfo.CanonicalIdentity} has no verified .NET structured/NativeAOT lowering at offset {Current.Offset}");
            if (Take("int"))
            {
                CoreTypeRegistry.RequireExecutableStructuredNet("int", 0);
                if (!Take("?")) return IrValueType.I64;
                if (Current.Text == "?")
                    throw Error("E_OPTION_NESTED_UNSUPPORTED: int?? requires verified nested Option ABI");
                return IrValueType.OptionI64;
            }
            if (Take("bool") || Take("boolean"))
            {
                CoreTypeRegistry.RequireExecutableStructuredNet("bool", 0);
                if (Take("?"))
                    throw Error("E_OPTION_I64_ONLY: bool? requires Option<bool> lowering");
                return IrValueType.Bool;
            }
            if (Take("Array"))
            {
                CoreTypeRegistry.RequireExecutableStructuredNet("Array", 1);
                Expect("<");
                if (!Take("int"))
                    throw Error("E_ARRAY_I64_ONLY: fixed arrays support only Array<int>");
                if (Current.Text == ",")
                    throw new FormatException(
                        $"E_CORE_TYPE_ARITY: {CoreTypeRegistry.Lookup("Array")!.CanonicalIdentity} expects {CoreTypeRegistry.Lookup("Array")!.MinGenericArity} type argument at offset {Current.Offset}");
                Expect(">");
                return IrValueType.FixedArrayI64;
            }
            if (Take("Option"))
            {
                CoreTypeRegistry.RequireExecutableStructuredNet("Option", 1);
                Expect("<");
                if (Current.Text == ">")
                    throw new FormatException(
                        $"E_CORE_TYPE_ARITY: {CoreTypeRegistry.Lookup("Option")!.CanonicalIdentity} requires one type argument at offset {Current.Offset}");
                if (!Take("int"))
                    throw Error("E_OPTION_I64_ONLY: this NativeAOT slice admits only Option<int>; no nested or erased generic Option");
                if (Current.Text == ",")
                    throw new FormatException(
                        $"E_CORE_TYPE_ARITY: {CoreTypeRegistry.Lookup("Option")!.CanonicalIdentity} requires one type argument at offset {Current.Offset}");
                Expect(">");
                if (Take("?"))
                    throw Error("E_OPTION_NESTED_UNSUPPORTED: Option<int>? requires nested Option ABI");
                return IrValueType.OptionI64;
            }
            throw Error("Expected int, bool or closed Option<int> type");
        }
        private string Name()
        {
            string name = Current.Text;
            int at = Current.Offset;
            if (dotnetAlias is not null && name == dotnetAlias)
                throw Error("Imported .NET alias is reserved for static calls");
            // A catalogued prelude type this backend cannot lower fails as
            // unsupported (it is a use, not a forgery); lowered identities such
            // as Option/Some/None/int cannot be redeclared.
            if (CoreTypeRegistry.Lookup(name) is { Kind: CoreTypeRegistry.Kind.Type } unlowered &&
                !unlowered.IsExecutableInStructuredNet)
                throw new FormatException(
                    $"E_CORE_TYPE_LOWERING_UNSUPPORTED: {unlowered.CanonicalIdentity} has no verified .NET structured/NativeAOT lowering at offset {at}");
            if (CoreTypeRegistry.IsProtectedIdentity(name))
                throw new FormatException($"E_PRELUDE_SPOOF: {name} is a compiler-owned type/constructor identity at offset {at}");
            if (name.Length is < 1 or > MaxIdentifier ||
                !PortableUnicodeIdentifier.IsName(name) ||
                name.StartsWith(TrappedBodyPrefix, StringComparison.Ordinal) ||
                receiverClasses is not null && name.StartsWith(MethodPrefix, StringComparison.Ordinal) ||
                name is "if" or "ifnot" or "unless" or "else" or "while" or "loop" or "break" or "continue" or "return" or "let"
                    or "int" or "bool" or "true" or "false" or "and" or "or" or "xor"
                    or "define" or "pub" or "fnc" or "const" or "val" or "final"
                    or "struct" or "record" or "class" or "actor"
                    or "module" or "import" or "from" or "as" or "end"
                    or "do" or "fi" or "try" or "catch" or "finally"
                    or "is" or "type"
                    or "routine" or "async" or "isoactor" or "guard"
                    or "Some" or "None" or "Option" or "Array" or "trap" or "Result" or "Error"
                    or "Ok" or "Err" or "throw" or "raise" or "panic" or "new" or "match")
                throw new FormatException($"Invalid identifier at offset {at}");
            index++;
            return name;
        }
        private LocalBinding Lookup(string name, int at)
        {
            for (int i = scopes.Count - 1; i >= 0; i--)
                if (scopes[i].TryGetValue(name, out var binding))
                    return binding.ClassName is null ? binding : throw new FormatException(
                        $"E_UNSUPPORTED: '{name}' is a class instance, which can only be used to call its methods at offset {at}");
            throw new FormatException($"Undefined local '{name}' at offset {at}");
        }

        // Typed const and bare type-first scalars must be statically
        // evaluable; runtime calls/reads belong under val or let. Untyped
        // const folds only when this holds. Failed evaluation rejects source
        // before CFG/CIL emission.
        private static bool IsCompileTimeScalar(StructuredExpr expression) =>
            expression switch
            {
                StructuredInt or StructuredBool => true,
                StructuredNegate unary => IsCompileTimeScalar(unary.Value),
                StructuredBinary binary => IsCompileTimeScalar(binary.Left)
                                           && IsCompileTimeScalar(binary.Right),
                _ => false
            };

        // Java/Graal and LLVM admit shift distances 0..63 only; a const shift
        // outside that range fails at compile time rather than masking.
        private static int ConstantShiftDistance(long distance) =>
            distance is >= 0 and <= 63 ? (int)distance
                : throw new FormatException(
                    $"Shift distance {distance} is outside 0..63");

        private static long ConstantValue(StructuredExpr expression)
        {
            switch (expression)
            {
                case StructuredInt intLiteral: return intLiteral.Value;
                case StructuredBool boolLiteral: return boolLiteral.Value ? 1L : 0L;
                case StructuredNegate negate:
                    return checked(-ConstantValue(negate.Value));
                case StructuredConditional conditional:
                    return ConstantValue(conditional.Test) != 0
                        ? ConstantValue(conditional.WhenTrue)
                        : ConstantValue(conditional.WhenFalse);
                case StructuredBinary binary:
                    long left = ConstantValue(binary.Left);
                    if (binary.Operator == StructuredOperator.LogicalAnd && left == 0)
                        return 0;
                    if (binary.Operator == StructuredOperator.LogicalOr && left != 0)
                        return 1;
                    long right = ConstantValue(binary.Right);
                    return binary.Operator switch
                    {
                        StructuredOperator.Add => checked(left + right),
                        StructuredOperator.Subtract => checked(left - right),
                        StructuredOperator.Multiply => checked(left * right),
                        StructuredOperator.Divide => checked(left / right),
                        StructuredOperator.Remainder => Ores.Net.Runtime.StrictSigned64Arithmetic.Rem(left, right),
                        StructuredOperator.Modulo => Ores.Net.Runtime.StrictSigned64Arithmetic.Mod(left, right),
                        StructuredOperator.BitXor => left ^ right,
                        StructuredOperator.BitAnd => left & right,
                        StructuredOperator.BitOr => left | right,
                        StructuredOperator.ShiftLeft => left << ConstantShiftDistance(right),
                        StructuredOperator.ShiftRightLogical => (long)((ulong)left >> ConstantShiftDistance(right)),
                        StructuredOperator.ShiftRightArithmetic => left >> ConstantShiftDistance(right),
                        StructuredOperator.EqualI64 => left == right ? 1L : 0L,
                        StructuredOperator.NotEqualI64 => left != right ? 1L : 0L,
                        StructuredOperator.LessThanI64 => left < right ? 1L : 0L,
                        StructuredOperator.GreaterThanI64 => left > right ? 1L : 0L,
                        StructuredOperator.LessThanOrEqualI64 => left <= right ? 1L : 0L,
                        StructuredOperator.GreaterThanOrEqualI64 => left >= right ? 1L : 0L,
                        StructuredOperator.EqualBool => left == right ? 1L : 0L,
                        StructuredOperator.NotEqualBool => left != right ? 1L : 0L,
                        StructuredOperator.LogicalAnd => left != 0 && right != 0 ? 1L : 0L,
                        StructuredOperator.LogicalOr => left != 0 || right != 0 ? 1L : 0L,
                        StructuredOperator.LogicalXor => (left != 0) ^ (right != 0) ? 1L : 0L,
                        _ => throw new FormatException(
                            $"Unsupported const operator at offset {binary.Offset}")
                    };
                default:
                    throw new FormatException(
                        $"const initializer must be a compile-time scalar at offset {expression.Offset}");
            }
        }
        // Only closed Option<int> inspection operations are admitted.
        // Eager unwrap_or evaluates its fallback exactly once, even for Some.
        // Unsafe .unwrap(), ?. chaining and implicit conversion are forbidden.
        private StructuredExpr OptionPostfix(StructuredExpr option, int depth)
        {
            if (option.Type != IrValueType.OptionI64 || !Take("."))
                return option;
            int at = Current.Offset;
            if (Take("is_some"))
            {
                Expect("(");
                Expect(")");
                return new StructuredOptionPresent(at, option);
            }
            if (Take("is_none"))
            {
                Expect("(");
                Expect(")");
                return new StructuredOptionAbsent(at, option);
            }
            if (Take("unwrap"))
            {
                Expect("(");
                Expect(")");
                return TypedNode(new StructuredOptionUnwrap(at, option), option);
            }
            if (Take("unwrap_or"))
            {
                Expect("(");
                var fallback = Expr(depth + 1);
                Require(fallback, IrValueType.I64, "Option<int>.unwrap_or fallback must be int");
                Expect(")");
                return new StructuredOptionOr(at, option, fallback);
            }
            throw Error("E_OPTION_METHOD_UNSUPPORTED: use is_some(), is_none(), unwrap(), or unwrap_or(int)");
        }
        // The structured NativeAOT subset admits only already-declared,
        // statically bound unary named helper functions. It deliberately
        // does NOT implement actor graphs, inline closures, partial calls,
        // asynchronous flattening, or an implicit dynamic fallback.
        // f <| g <| x is right associative and uses the same typed call CFG
        // as x |> g |> f, with no repeated evaluation of x.
        private StructuredExpr Expr(int depth)
        {
            Budget(depth);
            var reverse = new List<(string Name, int Offset)>();
            while (index + 1 < tokens.Count && tokens[index + 1].Text == "<|")
            {
                if (reverse.Count >= 64)
                    throw Error("E_VALUE_PIPE_BUDGET: reverse application exceeds 64 stages");
                int at = Current.Offset;
                string stage = Name();
                Expect("<|");
                reverse.Add((stage, at));
            }

            var value = Conditional(depth + 1);
            if (reverse.Count > 0 && Current.Text == "|>")
                throw Error("E_VALUE_PIPE_DIRECTION: parenthesize mixed <| and |> applications");
            for (int i = reverse.Count - 1; i >= 0; --i)
                value = ApplyValueStage(reverse[i].Name, reverse[i].Offset, value);

            int forwards = 0;
            while (Current.Text == "|>")
            {
                int at = Current.Offset;
                index++;
                if (++forwards > 64)
                    throw Error("E_VALUE_PIPE_BUDGET: forward application exceeds 64 stages");
                if (Take("await"))
                {
                    if (Current.Text is "(" or "<")
                        throw Error("E_VALUE_PIPE_STAGE: await takes only the left-hand value");
                    Require(value, IrValueType.I64, "E_SUSPENDS_UNSUPPORTED: immediate await requires int");
                    continue;
                }
                if (Take("match"))
                {
                    value = ReadMatchValue(at, depth + 1, value);
                    continue;
                }
                if (Current.Text is "if" or "ifnot" or "unless")
                {
                    bool inverted = Current.Text != "if";
                    index++;
                    var predicate = ReceiverPredicate(value, depth + 1);
                    Require(predicate, IrValueType.Bool, "Value if condition requires bool");
                    if (inverted)
                        predicate = CheckedBinary(at, StructuredOperator.EqualBool,
                            predicate, new StructuredBool(at, false), IrValueType.Bool);
                    Expect("then");
                    value = ReadValueIf(at, predicate, depth, false);
                    continue;
                }
                if (Current.Text == "?" || ReceiverPredicateStarts())
                {
                    value = ReceiverPredicate(value, depth + 1);
                    if (Take("?"))
                    {
                        Require(value, IrValueType.Bool, "Conditional test requires bool");
                        var yes = ReadTernaryArm(depth + 1, false, ":");
                        Expect(":");
                        var no = ReadTernaryArm(depth + 1, false, ";", conditionalOnly: true);
                        Require(no, yes.Type, "Conditional result types differ");
                        value = CheckedConditional(at, value, yes, no);
                    }
                    continue;
                }
                string name = Name();
                value = ApplyValueStage(name, at, value);
            }
            if (Current.Text == "<|")
                throw Error("E_VALUE_PIPE_DIRECTION: parenthesize mixed |> and <| applications");
            if (Current.Text == "^")
                throw Error("Reserved AttoLang operator '^' in expressions; use Integer.bit_xor(a, b)");
            return value;
        }

        private bool ReceiverPredicateStarts() =>
            Current.Text is "is" or "<" or ">" or "<=" or ">=" or "eq" or "==" or "neq" or "!=";

        private StructuredExpr ReceiverPredicate(StructuredExpr input, int depth)
        {
            Budget(depth);
            int at = Current.Offset;
            if (Take("is"))
            {
                Take("type");
                Expect("int");
                Require(input, IrValueType.I64, "Receiver int type test requires proven int");
                // Preserve evaluation of the operand even for an always-true
                // checked scalar test; never erase a potentially failing call.
                return CheckedBinary(at, StructuredOperator.GreaterThanOrEqualI64,
                    input, new StructuredInt(at, long.MinValue), IrValueType.Bool);
            }
            if (!ReceiverPredicateStarts()) return input;
            string op = Current.Text;
            index++;
            bool equality = op is "eq" or "==" or "neq" or "!=";
            var right = equality ? Compare(depth + 1) : Shift(depth + 1);
            if (equality)
            {
                Require(right, input.Type, "Equality requires matching operands");
                if (input.Type is not (IrValueType.I64 or IrValueType.Bool))
                    throw Error("Receiver equality requires int or bool");
                bool neq = op is "neq" or "!=";
                var comparison = input.Type == IrValueType.Bool
                    ? (neq ? StructuredOperator.NotEqualBool : StructuredOperator.EqualBool)
                    : (neq ? StructuredOperator.NotEqualI64 : StructuredOperator.EqualI64);
                return CheckedBinary(at, comparison, input, right, IrValueType.Bool);
            }
            Require(input, IrValueType.I64, "Comparison requires int operands");
            Require(right, IrValueType.I64, "Comparison requires int operands");
            return CheckedBinary(at, op switch
            {
                "<" => StructuredOperator.LessThanI64,
                ">" => StructuredOperator.GreaterThanI64,
                "<=" => StructuredOperator.LessThanOrEqualI64,
                ">=" => StructuredOperator.GreaterThanOrEqualI64,
                _ => throw Error("Unrecognized receiver comparison")
            }, input, right, IrValueType.Bool);
        }

        private StructuredExpr ApplyValueStage(string name, int at, StructuredExpr input)
        {
            if (scopes.Any(scope => scope.ContainsKey(name)))
                throw new FormatException(
                    $"E_VALUE_PIPE_STAGE: local '{name}' is not a proven callable at offset {at}");
            if (!visible.TryGetValue(name, out var target))
                throw new FormatException(
                    $"E_VALUE_PIPE_STAGE: named helper '{name}' is undefined or not visible at offset {at}");
            if (target.Parameters.Count != 1)
                throw new FormatException(
                    $"E_VALUE_PIPE_ARITY: '{name}' must have exactly one typed parameter at offset {at}");
            Require(input, target.Parameters[0].Type, "Value-pipeline stage input type mismatch");
            int height = Height(input) + 1;
            if (height > MaxDepth)
                throw new FormatException($"Value-pipeline AST depth exceeds limit at offset {at}");
            var call = new StructuredCall(at, target.Name,
                Array.AsReadOnly(new StructuredExpr[] { input }), target.ResultType);
            expressionHeights.Add(call, height);
            return RequireValue(call);
        }
        private StructuredExpr Conditional(int depth)
        {
            Budget(depth);
            int expressionStart = Current.Offset;
            if (Current.Text is "if" or "ifnot" or "unless")
            {
                int valueIfAt = Current.Offset;
                bool writebackRoot = conditionalWritebackRoot == valueIfAt;
                bool inverted = Current.Text is "ifnot" or "unless";
                index++;
                var predicate = Expr(depth + 1);
                Require(predicate, IrValueType.Bool, "Value if condition requires bool");
                if (inverted)
                    predicate = CheckedBinary(valueIfAt, StructuredOperator.EqualBool,
                        predicate, new StructuredBool(valueIfAt, false), IrValueType.Bool);
                Expect("then");
                return ReadValueIf(valueIfAt, predicate, depth, writebackRoot);
            }
            var test = LogicalOr(depth + 1);
            if (Current.Text != "?") return test;
            int at = Current.Offset;
            index++;
            Require(test, IrValueType.Bool, "Conditional test requires bool");
            bool ternaryWritebackRoot = conditionalWritebackRoot == expressionStart;
            var yes = ReadTernaryArm(depth + 1, ternaryWritebackRoot, ":");
            Expect(":");
            var no = ReadTernaryArm(depth + 1, ternaryWritebackRoot, ";",
                conditionalOnly: true);
            if (yes.Type != no.Type)
                throw new FormatException($"Conditional result types differ at offset {at}");
            return CheckedConditional(at, test, yes, no);
        }
        // A direct brace always commits to an explicit result block.
        // Single-result blocks require no new local lifetime or task writeback
        // authority. Preserve the existing typed conditional CFG join.
        private StructuredExpr ReadTernaryArm(int depth, bool root, string terminator,
            bool conditionalOnly = false)
        {
            Budget(depth);
            if (!Take("{"))
                return ReadConditionalStatementArm(depth, root, terminator, conditionalOnly);
            if (!Take("return") && !Take("^"))
                throw Error("E_VALUE_ARM: ternary block requires explicit return or ^; lexical prefixes are not lowered");
            var value = ReadConditionalStatementArm(depth + 1, false, "}");
            Take(";");
            if (!Take("}"))
                throw Error("E_VALUE_ARM: single-result ternary block requires closing '}'");
            return value;
        }
        private StructuredExpr LogicalOr(int depth)
        {
            Budget(depth);
            var left = LogicalXor(depth + 1);
            while (Current.Text is "or" or "||")
            {
                int at = Current.Offset;
                index++;
                var right = LogicalXor(depth + 1);
                Require(left, IrValueType.Bool, "Logical operator requires bool operands");
                Require(right, IrValueType.Bool, "Logical operator requires bool operands");
                left = CheckedBinary(at, StructuredOperator.LogicalOr,
                    left, right, IrValueType.Bool);
            }
            return left;
        }
        private StructuredExpr LogicalXor(int depth)
        {
            Budget(depth);
            var left = LogicalAnd(depth + 1);
            while (Current.Text == "xor")
            {
                int at = Current.Offset;
                index++;
                var right = LogicalAnd(depth + 1);
                Require(left, IrValueType.Bool, "Logical operator requires bool operands");
                Require(right, IrValueType.Bool, "Logical operator requires bool operands");
                left = CheckedBinary(at, StructuredOperator.LogicalXor,
                    left, right, IrValueType.Bool);
            }
            return left;
        }
        private StructuredExpr LogicalAnd(int depth)
        {
            Budget(depth);
            var left = IntegerOr(depth + 1);
            while (Current.Text is "and" or "&&")
            {
                int at = Current.Offset;
                index++;
                var right = IntegerOr(depth + 1);
                Require(left, IrValueType.Bool, "Logical operator requires bool operands");
                Require(right, IrValueType.Bool, "Logical operator requires bool operands");
                left = CheckedBinary(at, StructuredOperator.LogicalAnd,
                    left, right, IrValueType.Bool);
            }
            return left;
        }
        // Both get(index) and get_copy(index) perform a checked, Copy<int>
        // lookup over the SAME immutable, fixed-size scalar SSA values.
        // The signed index is evaluated once, and no address/loan escapes.
        // This does not enable mutable Array<T>, general copy traits, or
        // LLVM's full actor-owned dynamic collection semantics.
        private StructuredExpr ArrayPostfix(StructuredExpr array, int depth)
        {
            if (array.Type != IrValueType.FixedArrayI64)
                return array;
            // Linked/module parsing tokenizes brackets for unrelated syntax.
            // A fixed array must never slip past the typed Option access
            // verifier through an indexed postfix, even on an out-of-bounds
            // miss. Keep this negative compiler-owned, not a parse accident.
            if (Current.Text == "[")
                throw Error("E_SAFE_COLLECTION_ACCESS_UNSUPPORTED: use typed checked get/get_copy; [] lowering is unsupported");
            if (!Take("."))
                return array;
            int at = Current.Offset;
            string operation = Current.Text;
            if (!Take("get") && !Take("get_copy"))
                throw Error("E_ARRAY_METHOD_UNSUPPORTED: fixed Array<int> only supports get(int) or get_copy(int)");
            Expect("(");
            var atIndex = Expr(depth + 1);
            Require(atIndex, IrValueType.I64,
                $"Array<int>.{operation} index must be int");
            Expect(")");
            return OptionPostfix(new StructuredArrayGet(at, array, atIndex), depth);
        }
        // Equality binds more tightly than integer XOR, which binds more
        // tightly than logical conjunction. Boolean punctuation XOR is invalid.
        private StructuredExpr IntegerOr(int depth)
        {
            Budget(depth);
            var left = IntegerXor(depth + 1);
            while (Current.Text == "|")
            {
                int at = Current.Offset;
                index++;
                var right = IntegerXor(depth + 1);
                Require(left, IrValueType.I64, "Integer OR requires int operands");
                Require(right, IrValueType.I64, "Integer OR requires int operands");
                left = CheckedBinary(at, StructuredOperator.BitOr, left, right, IrValueType.I64);
            }
            return left;
        }
        private StructuredExpr IntegerXor(int depth)
        {
            Budget(depth);
            var left = IntegerAnd(depth);
            while (Current.Text == "^^")
            {
                int at = Current.Offset;
                index++;
                var right = IntegerAnd(depth);
                Require(left, IrValueType.I64, "Integer XOR requires int operands");
                Require(right, IrValueType.I64, "Integer XOR requires int operands");
                left = CheckedBinary(at, StructuredOperator.BitXor, left, right, IrValueType.I64);
            }
            return left;
        }
        // Integer & binds below equality and above integer ^^; && remains lazy Boolean conjunction.
        private StructuredExpr IntegerAnd(int depth)
        {
            Budget(depth);
            var left = Equal(depth + 1);
            while (Current.Text == "&")
            {
                int at = Current.Offset;
                index++;
                var right = Equal(depth + 1);
                Require(left, IrValueType.I64, "Integer AND requires int operands");
                Require(right, IrValueType.I64, "Integer AND requires int operands");
                left = CheckedBinary(at, StructuredOperator.BitAnd, left, right, IrValueType.I64);
            }
            return left;
        }
        private StructuredExpr Equal(int depth)
        {
            var left = Compare(depth + 1);
            while (Current.Text is "==" or "eq" or "!=" or "neq" or "!eq")
            {
                int at = Current.Offset;
                bool notEqual = Current.Text is "!=" or "neq" or "!eq";
                index++;
                var right = linking?.AllowsHostedText != true &&
                    left.Type == IrValueType.GuestText && IsOrdinaryText(Current.Text)
                    ? new StructuredGuestText(Current.Offset, ErrorMessage()) : Compare(depth + 1);
                if (left.Type == IrValueType.OptionI64 ||
                    right.Type == IrValueType.OptionI64)
                {
                    Require(left, IrValueType.OptionI64,
                        "E_OPTION_EQUALITY_TYPE: Option<int> equality requires two Option<int> operands");
                    Require(right, IrValueType.OptionI64,
                        "E_OPTION_EQUALITY_TYPE: Option<int> equality requires two Option<int> operands");
                    left = new StructuredOptionEqual(at, left, right, notEqual);
                }
                else
                {
                    if (left.Type != right.Type || left.Type is not
                        (IrValueType.Bool or IrValueType.I64 or IrValueType.GuestError or IrValueType.GuestText))
                        throw new FormatException($"Equality requires matching int or bool operands at offset {at}");
                    var op = left.Type switch
                    {
                        IrValueType.Bool => notEqual ? StructuredOperator.NotEqualBool : StructuredOperator.EqualBool,
                        IrValueType.GuestError => notEqual ? StructuredOperator.NotEqualGuestError : StructuredOperator.EqualGuestError,
                        IrValueType.GuestText => notEqual ? StructuredOperator.NotEqualGuestText : StructuredOperator.EqualGuestText,
                        _ => notEqual ? StructuredOperator.NotEqualI64 : StructuredOperator.EqualI64
                    };
                    left = CheckedBinary(at, op, left, right, IrValueType.Bool);
                }
            }
            return left;
        }
        private StructuredExpr Compare(int depth)
        {
            var left = Shift(depth + 1);
            while (true)
            {
                if (Take("is"))
                {
                    Require(left, IrValueType.GuestError, "Type inspection requires Error in this backend");
                    string name = Current.Text;
                    if (name is not ("Error" or "ArithmeticOverflowError" or "DivisionByZeroError" or "OptionUnwrapError" or "ResultUnwrapError" or "OptionAbsentError"))
                        throw Error("Unsupported nominal Error type test");
                    index++;
                    left = TypedNode(new StructuredErrorTest(left.Offset, left, name, IsType: true), left);
                    continue;
                }
                if (Current.Text == "as")
                {
                    int castAt = Current.Offset;
                    index++;
                    if (Take("?"))
                        throw new FormatException(
                            $"Optional cast as? requires verified Option<T> lowering at offset {castAt}");
                    if (Current.Text is not ("int" or "bool" or "boolean"))
                        throw new FormatException(
                            $"Checked cast requires a reifiable supported scalar target at offset {castAt}");
                    IrValueType target = Type();
                    // .NET scalar bootstrap has no tagged dynamic value:
                    // checked identity is the only provable cast. Do not bitcast.
                    if (left.Type != target)
                        throw new FormatException(
                            $"Impossible checked scalar cast at offset {castAt}");
                    // Static checked identity: deliberately retain the operand,
                    // once evaluated, rather than add a conversion node.
                    continue;
                }
                if (Current.Text is not ("<" or ">" or "<=" or ">=")) break;
                int at = Current.Offset;
                StructuredOperator comparison = Current.Text switch
                {
                    "<" => StructuredOperator.LessThanI64,
                    ">" => StructuredOperator.GreaterThanI64,
                    "<=" => StructuredOperator.LessThanOrEqualI64,
                    ">=" => StructuredOperator.GreaterThanOrEqualI64,
                    _ => throw Error("Unrecognized relational operator")
                };
                index++;
                var right = Shift(depth + 1);
                Require(left, IrValueType.I64, "Comparison requires int operands");
                Require(right, IrValueType.I64, "Comparison requires int operands");
                left = CheckedBinary(at, comparison, left, right, IrValueType.Bool);
            }
            return left;
        }
        private bool AdjacentTokenAt(int at, string text) =>
            at < tokens.Count && tokens[at].Text == text &&
            tokens[at].Offset == tokens[at - 1].Offset + 1;

        // atto-spec bitwise-and-stream-operators-v1: shift binds less tightly
        // than additive and more tightly than comparison. `<<<` (left), `>>>`
        // (logical right) and the infix word `ashr` (arithmetic right). The
        // lexer keeps '<' and '>' single, so arrows must be adjacent tokens.
        // `<<`/`>>` are typed channel/stream I/O, never shifts, and this
        // scalar compiler has no channel I/O lowering: they fail closed.
        private StructuredExpr Shift(int depth)
        {
            Budget(depth);
            var left = Add(depth + 1);
            while (true)
            {
                int at = Current.Offset;
                StructuredOperator op;
                if (Current.Text == "ashr")
                {
                    index++;
                    op = StructuredOperator.ShiftRightArithmetic;
                }
                else if (Current.Text is "<" or ">" && AdjacentTokenAt(index + 1, Current.Text))
                {
                    string arrow = Current.Text;
                    if (!AdjacentTokenAt(index + 2, arrow))
                        throw new FormatException(
                            $"'{arrow}{arrow}' is typed channel/stream I/O, not a bit shift, and this " +
                            $"backend has no channel I/O lowering; use '<<<', '>>>' or 'ashr' at offset {at}");
                    index += 3;
                    op = arrow == "<" ? StructuredOperator.ShiftLeft
                        : StructuredOperator.ShiftRightLogical;
                }
                else break;
                var right = Add(depth + 1);
                Require(left, IrValueType.I64, "Shift requires int operands");
                Require(right, IrValueType.I64, "Shift requires int operands");
                left = CheckedBinary(at, op, left, right, IrValueType.I64);
            }
            return left;
        }
        private StructuredExpr Add(int depth)
        {
            Budget(depth);
            var left = Multiply(depth + 1);
            while (Current.Text is "+" or "-")
            {
                int at = Current.Offset;
                StructuredOperator op = Take("+") ? StructuredOperator.Add :
                    (Take("-") ? StructuredOperator.Subtract :
                    throw Error("Invalid additive operator"));
                var right = Multiply(depth + 1);
                if (linking?.AllowsHostedText == true && op == StructuredOperator.Add &&
                    left.Type == IrValueType.GuestText && right.Type == IrValueType.GuestText)
                {
                    left = CheckedBinary(at, StructuredOperator.ConcatGuestText, left, right, IrValueType.GuestText);
                    continue;
                }
                Require(left, IrValueType.I64, "Arithmetic requires int operands");
                Require(right, IrValueType.I64, "Arithmetic requires int operands");
                left = CheckedBinary(at, op, left, right, IrValueType.I64);
            }
            return left;
        }
        private StructuredExpr Multiply(int depth)
        {
            Budget(depth);
            var left = PropagatePostfix(depth + 1);
            while (Current.Text is "*" or "/")
            {
                int at = Current.Offset;
                // int / int is a double, and this lane has no floating-point type.
                if (Current.Text == "/") throw IntDivision.Refuse(at);
                index++;
                var right = PropagatePostfix(depth + 1);
                Require(left, IrValueType.I64, "Multiplication requires int operands");
                Require(right, IrValueType.I64, "Multiplication requires int operands");
                left = CheckedBinary(at, StructuredOperator.Multiply,
                    left, right, IrValueType.I64);
            }
            return left;
        }
        // The only admitted anonymous call is an immediate zero-argument
        // invocation of literal checked i64 arithmetic, with no closure ABI.
        private StructuredExpr ClosedNullary(int depth)
        {
            Budget(depth);
            try
            {
                Expect("||");
                bool annotated = false;
                if (Take("("))
                {
                    annotated = true;
                    if (!Take(":")) Expect("=>");
                    Expect("int");
                    Expect(")");
                }
                else if (Take(":") || Take("=>")) { annotated = true; Expect("int"); }
                Expect("->");
                bool braced = Take("{");
                if (braced) Expect("return");
                int nesting = 0;
                for (int j = index; j < tokens.Count; j++)
                {
                    string t = tokens[j].Text;
                    if (nesting == 0 && (t == (braced ? ";" : ")") || (!braced && t == "as"))) break;
                    if (t == "(") nesting++;
                    else if (t == ")") nesting--;
                    else if (t is not ("+" or "-" or "*") &&
                             (t.Length == 0 || t[0] is < '0' or > '9'))
                        throw Error("closed body requires literal i64 arithmetic");
                    if (nesting < 0) throw Error("unbalanced closed body");
                }
                var body = Add(depth + 1);
                Require(body, IrValueType.I64, "closed nullary result requires int");
                if (braced) { Expect(";"); Expect("}"); }
                if (Take("as"))
                {
                    if (annotated) throw new FormatException("duplicate lambda result annotation");
                    Expect("<"); Expect("int"); Expect(">");
                }
                Expect(")");
                Expect("(");
                Expect(")");
                return body;
            }
            catch (FormatException ex)
            {
                throw new FormatException("NET_CLOSED_NULLARY: " + ex.Message, ex);
            }
        }

        private StructuredExpr Unary(int depth)
        {
            Budget(depth);
            int offset = Current.Offset;
            if (linking?.AllowsHostedText == true && IsOrdinaryText(Current.Text))
                return TaggedPostfix(new StructuredGuestText(offset, ReadTextLiteral()), depth);
            if (Current.Text == "spawn")
                throw new FormatException($"E_SPAWN_OPTIONS_UNSUPPORTED: actor spawn requires typed initialization, resource admission and runtime lowering at offset {offset}");
            if (Take("match")) return ReadMatchValue(offset, depth);
            if (AtSyncTask())
            {
                index += 2;
                if (trapOperandDepth != 0)
                    throw Error("E_TRAP_INLINE_TASK_UNSUPPORTED: outlining a sync task requires lexical writeback on failure");
                return TaggedPostfix(new StructuredSyncTaskValue(offset, ReadInlineTask(depth + 1, imperative: false,
                    writeBack: directInlineWritebackOffset == offset)), depth);
            }
            if (inlineTaskDepth != 0 && Current.Text is "await" or "yield")
                throw Error("E_SYNC_TASK_SUSPEND: this suspension lacks a same-thread continuation");
            if (Take("await"))
            {
                if (Current.Text == "task")
                    throw Error("E_SUSPENDS_UNSUPPORTED: scheduled task await requires typed continuation lowering");
                var operand = Unary(depth + 1);
                Require(operand, IrValueType.I64, "E_SUSPENDS_UNSUPPORTED: immediate await requires int");
                return operand;
            }
            if (Take("trap") || Take("trap!")) return TrapOperand(offset, depth);
            if (Take("Ok")) return TaggedPostfix(NewResult(offset, success: true, depth), depth);
            if (Take("Err")) return TaggedPostfix(NewResult(offset, success: false, depth), depth);
            if (receiverClasses is not null && Current.Text == "new" && tokens[index + 1].Text != "Error")
                return MethodValue(NewInstance(), offset, depth);
            if (Take("new") || Current.Text == "Error")
            {
                Expect("Error");
                Expect("(");
                string message = ErrorMessage();
                Expect(")");
                return TaggedPostfix(new StructuredGuestError(offset, message), depth);
            }
            if (Current.Text == "Integer" && index + 2 < tokens.Count &&
                tokens[index + 1].Text == "." && tokens[index + 2].Text is "rem" or "mod" or "div_trunc" or "bit_xor")
            {
                var operation = tokens[index + 2].Text switch
                {
                    "rem" => StructuredOperator.Remainder,
                    "mod" => StructuredOperator.Modulo,
                    "div_trunc" => StructuredOperator.Divide,
                    _ => StructuredOperator.BitXor
                };
                index += 3;
                Expect("(");
                var left = Expr(depth + 1);
                Expect(",");
                var right = Expr(depth + 1);
                Expect(")");
                Require(left, IrValueType.I64, "Named integer arithmetic requires int operands");
                Require(right, IrValueType.I64, "Named integer arithmetic requires int operands");
                return CheckedBinary(offset, operation, left, right, IrValueType.I64);
            }
            if (Current.Text.Length > 0 && Current.Text[0] is '\'' or '"' or '\u0060')
                throw new FormatException(
                    $"STRING_BACKEND_UNSUPPORTED: quoted strings and template interpolation require typed String CFG/CIL/NativeAOT lowering at offset {Current.Offset}");
            if (Current.Text == "rt")
            {
                int at = Current.Offset;
                index++;
                string operation = Current.Text;
                if (operation is "ref" or "unref" or "deref" or "raw")
                    throw new FormatException(
                        $"Pointer-style operation 'rt {operation}' is not valid Oreslang source; use rt copy/share/take/borrow or rt mut borrow; unsupported in the .NET structured backend at offset {at}");

                string ownership = operation;
                if (operation == "mut" && index + 1 < tokens.Count &&
                    tokens[index + 1].Text == "borrow")
                    ownership = "mut borrow";
                if (operation == "borrow" && index + 1 < tokens.Count &&
                    tokens[index + 1].Text == "mut")
                    ownership = "mut borrow"; // compatible legacy order, same unsupported typed gate
                if (ownership is "copy" or "share" or "take" or "borrow" or "mut borrow")
                    throw new FormatException(
                        $"Ownership operation 'rt {ownership}' requires typed actor-arena lowering; unsupported in the .NET structured backend at offset {at}");

                throw new FormatException(
                    $"Runtime ownership operation requires typed lowering; unsupported in the .NET structured backend at offset {at}");
            }
            if (Take("copy!") || Take("copy!!"))
            {
                // I64 and Bool are identity-free values. Lower their copy to
                // the existing typed expression exactly once; no reference
                // or ownership capability is manufactured.
                var operand = Unary(depth + 1);
                if (operand.Type is not (IrValueType.I64 or IrValueType.Bool))
                    throw new FormatException($"E_COPY_UNSUPPORTED_TYPE: non-scalar copy needs checked ownership lowering at offset {offset}");
                return operand;
            }
            if (Take("+"))
            {
                var operand = Unary(depth + 1);
                Require(operand, IrValueType.I64, "Unary plus requires int");
                return operand;
            }
            // Prefix logical not on a bool operand. Lowered as a typed
            // conditional (operand ? false : true) over the existing bool CFG.
            if (Current.Text is "!" or "¬")
            {
                int at = Current.Offset;
                index++;
                var operand = Unary(depth + 1);
                Require(operand, IrValueType.Bool, "Logical not requires bool");
                return CheckedConditional(at, operand,
                    new StructuredBool(at, false), new StructuredBool(at, true));
            }
            if (Current.Text == "-")
            {
                int at = Current.Offset;
                index++;
                if (Current.Text.Replace("_", "", StringComparison.Ordinal).TrimStart('0') == "9223372036854775808")
                {
                    index++;
                    return new StructuredInt(at, long.MinValue);
                }
                var operand = Unary(depth + 1);
                Require(operand, IrValueType.I64, "Unary minus requires int");
                return CheckedNegate(at, operand);
            }
            if (Take("("))
            {
                if (Current.Text == "||")
                    return ClosedNullary(depth + 1);
                var inner = Expr(depth + 1);
                Expect(")");
                return TaggedPostfix(inner, depth);
            }
            if (Take("Array"))
            {
                Expect(".");
                Expect("of");
                Expect("(");
                var elements = new List<StructuredExpr>();
                if (Current.Text != ")")
                {
                    do
                    {
                        if (elements.Count >= OresCfgVerifier.MaxFixedArrayElements)
                            throw Error("E_ARRAY_SIZE: fixed Array<int> exceeds admitted element budget");
                        var item = Expr(depth + 1);
                        Require(item, IrValueType.I64, "Array.of elements must be int");
                        elements.Add(item);
                    } while (Take(","));
                }
                Expect(")");
                return ArrayPostfix(new StructuredFixedArray(
                    offset, Array.AsReadOnly(elements.ToArray())), depth);
            }
            if (Take("Some"))
            {
                Expect("(");
                var payload = Expr(depth + 1);
                Require(payload, IrValueType.I64, "Some(int) payload must be int");
                Expect(")");
                return OptionPostfix(new StructuredSome(offset, payload), depth);
            }
            if (Take("None"))
                return OptionPostfix(new StructuredNone(offset), depth);
            if (Take("true")) return new StructuredBool(offset, true);
            if (Take("false")) return new StructuredBool(offset, false);
            string raw = Current.Text;
            if (raw.Length > 0 && Digit(raw[0]))
            {
                index++;
                if (!long.TryParse(raw.Replace("_", "", StringComparison.Ordinal),
                    NumberStyles.None, CultureInfo.InvariantCulture, out long n))
                    throw new FormatException($"Invalid i64 at offset {offset}");
                return new StructuredInt(offset, n);
            }
            if (dotnetAlias is not null && Current.Text == dotnetAlias)
            {
                index++;
                Expect(".");
                bool isAbs = Take("Abs");
                bool isMin = !isAbs && Take("Min");
                if (!isAbs && !isMin) Expect("Max");
                Expect("(");
                var left = Expr(depth + 1);
                Require(left, IrValueType.I64, "System.Math requires int operands");
                if (isAbs)
                {
                    Expect(")");
                    int absHeight = Height(left) + 1;
                    if (absHeight > MaxDepth) throw Error("Host call AST depth exceeds limit");
                    var abs = new StructuredDotnetMathAbs(offset, left);
                    expressionHeights.Add(abs, absHeight);
                    return abs;
                }
                Expect(",");
                var right = Expr(depth + 1);
                Require(right, IrValueType.I64, "System.Math requires int operands");
                Expect(")");
                int height = Math.Max(Height(left), Height(right)) + 1;
                if (height > MaxDepth) throw Error("Host call AST depth exceeds limit");
                var host = new StructuredDotnetMathBinary(offset, isMin, left, right);
                expressionHeights.Add(host, height);
                return host;
            }
            var name = Name();
            var aggregate = FindAggregate(name);
            if (aggregate is not null)
            {
                string field;
                if (aggregate.Wrapper == "Tuple")
                {
                    int openAt = Current.Offset;
                    Expect("[");
                    if (!int.TryParse(Current.Text, NumberStyles.None, CultureInfo.InvariantCulture,
                        out int slot) || slot < 0)
                        throw Error("Tuple projection requires a nonnegative constant index");
                    index++;
                    int closeAt = Current.Offset;
                    Expect("]");
                    field = slot.ToString(CultureInfo.InvariantCulture);
                    if (!aggregate.Values.ContainsKey(field)) throw Error("Tuple projection outside checked static shape");
                    verifiedTupleBrackets.Add(openAt);
                    verifiedTupleBrackets.Add(closeAt);
                }
                else
                {
                    if (!Take(".")) throw Error("Aggregate value cannot escape its compile-time local");
                    field = Name();
                }
                if (!aggregate.Values.TryGetValue(field, out var exact))
                    throw Error("Unknown inferred aggregate field");
                return exact switch
                {
                    StructuredBool flag => new StructuredBool(offset, flag.Value),
                    StructuredInt number => new StructuredInt(offset, number.Value),
                    StructuredRead read => new StructuredRead(offset, read.Name, read.Type),
                    _ => throw Error("Unverified aggregate field projection")
                };
            }
            bool localBinding = scopes.Any(scope => scope.ContainsKey(name));
            if (localBinding && Current.Text == "." && InstanceClass(name) is { } className)
                return MethodValue(className, offset, depth);
            // Option methods on local values must not be reinterpreted as
            // linked module qualification or static method dispatch.
            if (localBinding && Lookup(name, offset).Type is var taggedType &&
                (taggedType is IrValueType.OptionI64 or IrValueType.GuestError or IrValueType.GuestText || taggedType.IsResult()))
                return TaggedPostfix(new StructuredRead(offset, name, taggedType), depth);
            if (localBinding && Lookup(name, offset).Type == IrValueType.FixedArrayI64)
                return ArrayPostfix(new StructuredRead(offset, name, IrValueType.FixedArrayI64), depth);
            StructuredFunction? frozenTarget=null;
            if(frozenProvider&&frozenNamespaceBindings.TryGetValue(name,out var namespaceBinding)) {
                if(localBinding) throw Error("E_IMPORT_KIND: local shadows provider namespace");
                if(!Take(".")) throw Error("E_IMPORT_KIND: namespace is not a runtime value");
                string member=Name();
                if(Current.Text!="(") throw Error("E_IMPORT_KIND: expected direct namespace function call");
                frozenTarget=namespaceBinding(member);
            } else if (linking is not null)
                while (Take("."))
                {
                    if (localBinding) throw Error("Qualified access on local values requires nominal type lowering");
                    name += "." + Name();
                }
            bool explicitGeneric = false;
            bool scalarGeneric = scalarGenericParameters.TryGetValue(name, out string? genericParameter);
            if (scalarGeneric && !localBinding && Take("<"))
            {
                explicitGeneric = true;
                if (index + 1 < tokens.Count && tokens[index + 1].Text == "=")
                {
                    string label = Name();
                    Expect("=");
                    if (label != genericParameter)
                        throw Error("E_GENERIC_BINDER: unknown named generic parameter");
                }
                Expect("int");
                Expect(">");
                Expect("(");
            }
            if (explicitGeneric || Take("("))
            {
                if (localBinding) throw Error("Local value is not a statically bound callable");
                var target=frozenTarget;
                // Only the unqualified, unshadowed core gates are admitted.
                // Frozen/linking profiles keep ordinary resolved dispatch.
                if (target is null && linking is null && !frozenProvider &&
                    (name is "And" or "Or" or "Xor") && !visible.ContainsKey(name))
                {
                    int packOpen = Current.Offset;
                    bool pack = Take("[");
                    var operands = new List<StructuredExpr>();
                    if (Current.Text != (pack ? "]" : ")"))
                    {
                        do
                        {
                            if (operands.Count >= 32)
                                throw Error("Boolean reduction operand budget exceeded");
                            var operand = Expr(depth + 1);
                            Require(operand, IrValueType.Bool, name + " requires bool operands");
                            // Only literal packs in this profile. No premature
                            // lazy evaluation of effectful array construction.
                            if (pack && operand is not StructuredBool)
                                throw Error("Boolean array pack requires bool literals");
                            operands.Add(operand);
                        }
                        while (Take(","));
                    }
                    if (pack)
                    {
                        int packClose = Current.Offset;
                        Expect("]");
                        verifiedBooleanPackBrackets.Add(packOpen);
                        verifiedBooleanPackBrackets.Add(packClose);
                    }
                    Expect(")");
                    if (!pack && operands.Count < 2)
                        throw Error(name + " requires at least two scalar operands");
                    if (operands.Count == 0)
                        return new StructuredBool(offset, name == "And");
                    var op = name switch
                    {
                        "And" => StructuredOperator.LogicalAnd,
                        "Or" => StructuredOperator.LogicalOr,
                        _ => StructuredOperator.LogicalXor
                    };
                    var result = operands[0];
                    for (int i = 1; i < operands.Count; i++)
                        result = CheckedBinary(offset, op, result, operands[i], IrValueType.Bool);
                    return result;
                }
                if (target is null&&!visible.TryGetValue(name, out target))
                    throw new FormatException(
                        $"Undefined, recursive or forward typed helper call at offset {offset}");
                return TaggedPostfix(RequireValue(ReadArguments(target, offset, depth,
                    scalarGeneric ? target.Parameters[0].Name : null)), depth);
            }
            var binding = Lookup(name, offset);
            if (binding.Kind == StructuredBindingKind.Const && binding.ConstantValue.HasValue)
            {
                long constant = binding.ConstantValue.Value;
                return binding.Type == IrValueType.Bool
                    ? new StructuredBool(offset, constant != 0)
                    : new StructuredInt(offset, constant);
            }
            return new StructuredRead(offset, binding.StorageName ?? name, binding.Type);
        }
        // The arguments of a resolved call, after its "(".
        private StructuredCall ReadArguments(StructuredFunction target, int offset, int depth, string? genericLabel = null)
        {
            var args = new List<StructuredExpr>();
            if (Current.Text != ")")
            {
                do
                {
                    if (args.Count >= MaxParameters)
                        throw Error("Typed helper call argument budget exceeded");
                    if (genericLabel is not null && index + 1 < tokens.Count && tokens[index + 1].Text == ":")
                    {
                        string label = Name();
                        Expect(":");
                        if (args.Count != 0 || label != genericLabel)
                            throw Error("E_GENERIC_BINDER: invalid named runtime argument");
                    }
                    args.Add(args.Count < target.Parameters.Count
                        ? ExpectedExpr(depth + 1, target.Parameters[args.Count].Type)
                        : Expr(depth + 1));
                }
                while (Take(","));
            }
            Expect(")");
            if (args.Count != target.Parameters.Count)
                throw new FormatException($"Typed helper call arity mismatch at offset {offset}");
            for (int i = 0; i < args.Count; i++)
                Require(args[i], target.Parameters[i].Type, "Typed helper argument type mismatch");
            int height = 1;
            foreach (var arg in args) height = Math.Max(height, Height(arg) + 1);
            if (height > MaxDepth)
                throw new FormatException($"Typed helper call AST depth exceeds limit at offset {offset}");
            var node = new StructuredCall(offset, target.Name,
                Array.AsReadOnly(args.ToArray()), target.ResultType);
            expressionHeights.Add(node, height);
            return node;
        }
        private int conditionalReturnPlaces;
        // Runtime-valued scalar slice: one private typed SSA snapshot.
        // Reuse normal checked CFG branches and returns, never a second emitter.
        // Do not admit local task/match exits or cleanup-bearing scopes here.
        private (StructuredStmt Statement, bool Returns) ConditionalScalarReturn(int depth, int at)
        {
            if (localReturn is not null || inlineTaskDepth != 0 || guardFailureDepth != 0 ||
                trapOperandDepth != 0 || lexicalDeferScope is not null)
                throw Error("E_CONDITIONAL_RETURN_SCOPE_UNSUPPORTED");
            bool explicitSelector = Current.Text is "^?=" or "return?=";
            index++;
            var selectors = new HashSet<(IrValueType Type, long Bits)>();
            if (explicitSelector)
            {
                int openingOffset = Current.Offset;
                bool list = Take("[");
                do
                {
                    if (selectors.Count >= 64)
                        throw Error("E_CONDITIONAL_SELECTOR_LIMIT");
                    var item = ReadConditionalSelector();
                    if (!selectors.Add(item))
                        throw Error("E_CONDITIONAL_SELECTOR_DUPLICATE");
                } while (list && Take(","));
                if (list)
                {
                    int closingOffset = Current.Offset;
                    Expect("]");
                    // Only this successfully parsed selector pair is exempted.
                    // The full-program collection gate still rejects every unrelated bracket.
                    verifiedConditionalSelectorBrackets.Add(openingOffset);
                    verifiedConditionalSelectorBrackets.Add(closingOffset);
                }
            }
            var value = Expr(depth + 1);
            bool option = value.Type == IrValueType.OptionI64;
            bool result = value.Type is IrValueType.ResultI64 or IrValueType.ResultI64Text;
            if ((option || result) && (explicitSelector || activeReturnType != IrValueType.I64))
                throw Error("E_CONDITIONAL_TAGGED_RETURN_TYPE");
            if (!option && !result && (value.Type is not (IrValueType.I64 or IrValueType.Bool) ||
                value.Type != activeReturnType))
                throw Error("E_CONDITIONAL_RETURN_TYPE");
            if (selectors.Any(s => s.Type != value.Type))
                throw Error("E_CONDITIONAL_SELECTOR_TYPE");
            Expect(";");
            // Unspellable compiler-private binding. The enclosing true arm
            // confines its lifetime to this statement and prevents a hidden
            // local from entering any later loop/join environment.
            string place = "$atto_conditional_return_" + conditionalReturnPlaces++;
            var read = new StructuredRead(at, place, value.Type);
            StructuredExpr approval;
            if (option)
                approval = new StructuredOptionPresent(at, read);
            else if (result)
                approval = new StructuredResultInspect(at, read, CfgOpcode.ResultIsOk, IrValueType.Bool);
            else if (!explicitSelector)
                approval = value.Type == IrValueType.Bool ? read :
                    CheckedBinary(at, StructuredOperator.NotEqualI64, read,
                        new StructuredInt(at, 0), IrValueType.Bool);
            else
            {
                // Canonical order gives deterministic artifacts; predicates
                // read only the already-evaluated operand. Because admission
                // rejects duplicate typed keys, equality leaves are mutually
                // exclusive. Eager XOR is therefore union membership, without
                // two short-circuit CFG blocks per internal OR node. All leaves
                // are nonfaulting comparisons of the saved scalar and literals.
                var ordered = selectors.OrderBy(s => s.Bits).ToArray();
                StructuredExpr Membership(int start, int count)
                {
                    if (count == 1)
                    {
                        StructuredExpr constant = value.Type == IrValueType.Bool
                            ? new StructuredBool(at, ordered[start].Bits != 0)
                            : new StructuredInt(at, ordered[start].Bits);
                        return CheckedBinary(at, value.Type == IrValueType.Bool
                            ? StructuredOperator.EqualBool : StructuredOperator.EqualI64,
                            read, constant, IrValueType.Bool);
                    }
                    int left = count / 2;
                    return CheckedBinary(at, StructuredOperator.LogicalXor,
                        Membership(start, left), Membership(start + left, count - left),
                        IrValueType.Bool);
                }
                approval = Membership(0, ordered.Length);
            }
            // Only the true tag edge may project the payload. Some(0)
            // returns zero; None never reaches the checked unwrap.
            StructuredExpr returned = option ? new StructuredOptionUnwrap(at, read) :
                result ? new StructuredResultInspect(at, read, CfgOpcode.ResultUnwrap, IrValueType.I64) : read;
            var gated = new StructuredIf(at, approval,
                new StructuredStmt[] { new StructuredReturn(at, returned) }, null);
            return (new StructuredIf(at, new StructuredBool(at, true),
                new StructuredStmt[] { new StructuredLet(at, place, value.Type, value, StructuredBindingKind.Val), gated },
                null), false);
        }

        private (IrValueType Type, long Bits) ReadConditionalSelector()
        {
            if (Take("true")) return (IrValueType.Bool, 1L);
            if (Take("false")) return (IrValueType.Bool, 0L);
            bool negative = Take("-");
            string raw = Current.Text;
            if (raw.Length == 0 || !Digit(raw[0]) ||
                !long.TryParse((negative ? "-" : "") + raw.Replace("_", "", StringComparison.Ordinal),
                    NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long bits))
                throw Error("E_CONDITIONAL_SELECTOR_LITERAL");
            index++;
            return (IrValueType.I64, bits);
        }

        private static void Require(StructuredExpr expression,
            IrValueType expected, string reason)
        {
            if (expression.Type != expected)
                throw new FormatException($"{reason} at offset {expression.Offset}");
        }
    }
    private static bool Alpha(char c) =>
        c is (>= 'a' and <= 'z') or (>= 'A' and <= 'Z');
    private static bool Digit(char c) => c is >= '0' and <= '9';
}

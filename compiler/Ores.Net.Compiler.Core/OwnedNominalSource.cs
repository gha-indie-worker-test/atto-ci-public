using System.Globalization;
using System.Text;
using System.Text.Json;
using Ores.Net.Runtime.Http;

namespace Ores.Net.Compiler;

/// <summary>
/// Typed same-root nominal ownership frontend. Stateful classes and
/// cross-actor Shared transport require additional ownership proofs; this
/// profile admits immutable fields, implicit constructors, read receivers,
/// primitive operations and statically fenced frozen identity.
/// </summary>
public static partial class OresStructuredParser
{
    public static string EmitOwnedNominalCSharp(string source)
    {
        ValidateSourceInput(source);
        if (ReadNominalImportHeader(source, null, false).Count != 0)
            throw new FormatException("NET_NOMINAL_IMPORT: source imports require declared module graph emission");
        return ReadWithLoopLoans(loans =>
            new NominalSourceReader([new ResolvedSourceUnit("root", source, true, null, [])]) { KnownLoopLoans = loans }.Emit());
    }

    public sealed record OwnedNominalModuleCompilation(string CSharp,
        IReadOnlyList<SourceUnitIdentity> Sources, string GraphSha256)
    {
        /// <summary>The general actors of the program, as a live upgrade compares them.</summary>
        public IReadOnlyList<SourceActorContract> Actors { get; init; } = [];
        /// <summary>One line each, for the user.</summary>
        public IReadOnlyList<string> Warnings { get; init; } = [];
        /// <summary>A digest for each actor type, and who sends and starts what, for <c>atto-deploy</c>.</summary>
        public string ActorCode { get; init; } = "";
    }

    public static OwnedNominalModuleCompilation EmitOwnedNominalModules(string entrypoint,
        IReadOnlyList<string> sourceRoots, bool allowLibrary = false)
    {
        ResolvedSourceGraph graph = OresSourceModuleCompiler.LoadGraph(entrypoint, sourceRoots, ownedNominal: true);
        return ReadWithLoopLoans(loans =>
        {
            var reader = new NominalSourceReader(graph.Units) { KnownLoopLoans = loans };
            return new OwnedNominalModuleCompilation(reader.Emit(allowLibrary), graph.Witnesses, graph.GraphSha256)
                { Actors = reader.ActorContracts, ActorCode = reader.ActorCode, Warnings = graph.Warnings };
        });
    }

    private static List<Token> LexOwnedNominal(string source)
    {
        ValidateSourceInput(source);
        var lexer = new Lexer(source, moduleMode: true, ownedNominal: true, attachedStructTarget: true);
        var tokens = new List<Token>();
        do
        {
            tokens.Add(lexer.Read());
            if (tokens.Count > MaxTokens) throw new FormatException("Nominal source token budget exceeded");
        } while (tokens[^1].Text.Length != 0);
        // `throw e` and `trap f()` are also written without the `!`. Both words can be names too.
        for (int at = 1; at + 1 < tokens.Count; at++)
        {
            string word = tokens[at].Text, next = tokens[at + 1].Text, before = tokens[at - 1].Text;
            bool operand = next.Length != 0 && (char.IsAsciiLetter(next[0]) || next[0] == '_') && next is not ("is" or "eq" or "neq" or "of" or "in" or "as" or "do" or "then" or "over" or "and" or "or" or "xor");
            if (operand && (word is "throw" or "raise" && before is ";" or "{" or "}" or "do" or "then" or "else" or "fi" or "done" or "end" or "->" ||
                word == "trap" && before is "=" or ":=" or "<-" or "(" or "[" or "," or "?" or ":" or "return" or "->" or "{" or "}" or ";" or "do" or "then" or "else" or
                    "over" or "match" or "if" or "not" or "and" or "or" or "xor" or "!" or "&&" or "||" or "trap!"))
                tokens[at] = tokens[at] with { Text = word + "!" };
        }
        return tokens;
    }

    private sealed partial class NominalSourceReader
    {
        private sealed class SourceScope(ResolvedSourceUnit unit, int ordinal, List<Token> tokens)
        {
            internal ResolvedSourceUnit Unit { get; } = unit;
            internal List<Token> Tokens { get; } = tokens;
            /// <summary>Modules declared in the same file. A local variable may reuse such a name.</summary>
            internal HashSet<string> SiblingModules { get; } = new(StringComparer.Ordinal);
            internal string Canonical(string local) => "u" + ordinal.ToString(CultureInfo.InvariantCulture) + "_" + local;
            internal Dictionary<string, ResolvedSourceImport> Imports { get; } =
                BuildImports(unit.Imports);
            internal string? ModuleName { get; set; }
            internal bool PublicModule { get; set; }
        }

        private static Dictionary<string, ResolvedSourceImport> BuildImports(
            IReadOnlyList<ResolvedSourceImport> imports)
        {
            var result = new Dictionary<string, ResolvedSourceImport>(StringComparer.Ordinal);
            foreach (var import in imports)
                if (import.Import.Kind != "extension" && !result.TryAdd(import.Import.Name, import))
                    throw new FormatException("NET_NOMINAL_IMPORT: duplicate import " + import.Import.Name);
            return result;
        }

        private readonly IReadOnlyList<ResolvedSourceUnit> sourceUnits;
        private readonly SourceScope[] sourceScopes;
        private readonly Dictionary<string, SourceScope> sourceByIdentity;
        private readonly SourceScope entryScope;
        private readonly bool requireExplicitSupervisor;
        private SourceScope currentScope;
        private List<Token> tokens;

        internal NominalSourceReader(IReadOnlyList<ResolvedSourceUnit> units)
        {
            requireExplicitSupervisor = Ores.Net.Runtime.SourceWorkersPolicy.RequireExplicitSupervisor();
            _ = Ores.Net.Runtime.SourceWorkersPolicy.ChildLimit();
            sourceScopes = SplitModules(units);
            if (NeedsSharedMembers(units, sourceScopes)) sourceScopes = SplitModules(units = [.. units, .. SharedMemberUnits]);
            // Some passes read the same units again.
            if (NeedsPairs(sourceScopes) && !units.Any(unit => unit.Identity == PairUnitIdentity))
            {
                units = [.. units, PairUnit];
                sourceScopes = [.. sourceScopes, new SourceScope(PairUnit, sourceScopes.Length, LexOwnedNominal(PairUnit.Source))];
            }
            sourceUnits = units;
            sourceByIdentity = sourceScopes.ToDictionary(scope => scope.Unit.Identity, StringComparer.Ordinal);
            entryScope = sourceScopes.Single(scope => scope.Unit.Entry);
            currentScope = entryScope;
            tokens = entryScope.Tokens;
            ExpandProtocols();
        }

        // A program may declare modules and continue with its own functions after
        // them. Each module becomes a scope of its own, so its names stay behind
        // the module name, and the rest of the file is the root scope.
        private static SourceScope[] SplitModules(IReadOnlyList<ResolvedSourceUnit> units)
        {
            var scopes = new List<SourceScope>();
            foreach (ResolvedSourceUnit unit in units)
            {
                List<Token> all = LexOwnedNominal(unit.Source);
                int header = 0;
                while (all[header].Text is "namespace" or "use" or "import")
                {
                    while (all[header].Text is not (";" or "")) header++;
                    if (all[header].Text.Length != 0) header++;
                }
                all = JoinModulePaths(all, header, unit.Imports.Where(import => import.Import.Kind == "module")
                    .Select(import => import.Import.Binding), plainNames: false);
                all = QualifyImportedTypes(all, header, unit.Imports);
                WriteBracedModulesWithEnd(all, header);
                var modules = new List<(string Name, int Start, int End)>();
                int at = header;
                while (unit.Entry && ModuleEnd(all, at, out string name) is int end)
                {
                    modules.Add((name, at, end));
                    at = end;
                }
                if (modules.Count == 0 || all[at].Text.Length == 0 && modules.Count == 1)
                {
                    scopes.Add(new SourceScope(unit, scopes.Count, all));
                    continue;
                }
                var file = new List<SourceScope>();
                foreach (var (name, start, end) in modules)
                {
                    file.Add(new SourceScope(unit with { Identity = unit.Identity + "#" + name, Entry = false },
                        scopes.Count, [.. all[..header], .. all[start..end], all[^1]]));
                    scopes.Add(file[^1]);
                }
                file.Add(new SourceScope(unit, scopes.Count, [.. all[..header], .. all[at..]]));
                scopes.Add(file[^1]);
                foreach (SourceScope scope in file)
                    for (int module = 0; module < modules.Count; module++)
                    {
                        if (ReferenceEquals(scope, file[module])) continue;
                        string sibling = modules[module].Name;
                        var import = new ResolvedSourceImport(new SourceImport("module", sibling, "", all[modules[module].Start].Offset),
                            file[module].Unit.Identity);
                        if (!scope.Imports.TryAdd(sibling, import))
                            throw new FormatException("NET_NOMINAL_IMPORT: module " + sibling + " is declared twice or also imported");
                        scope.SiblingModules.Add(sibling);
                    }
            }
            return scopes.ToArray();
        }

        // Writes an imported type `C` as `C.C`, which every later pass reads like `module.C`.
        private static List<Token> QualifyImportedTypes(List<Token> all, int header, IReadOnlyList<ResolvedSourceImport> imports)
        {
            var types = new Dictionary<string, SourceImport>(StringComparer.Ordinal);
            foreach (ResolvedSourceImport resolved in imports.Where(import => import.Import.SelectsType))
                if (!types.TryAdd(resolved.Import.Name, resolved.Import))
                    throw new FormatException("NET_NOMINAL_IMPORT: duplicate import " + resolved.Import.Name);
            if (types.Count == 0) return all;
            List<Token> written = all[..header];
            for (int at = header; at < all.Count; at++)
            {
                Token token = all[at];
                string before = at == header ? "" : all[at - 1].Text;
                written.Add(token);
                if (before == "." || !types.TryGetValue(token.Text, out SourceImport? import)) continue;
                if (before is "class" or "enum" or "interface" or "type" or "module" or "fnc")
                    throw new FormatException($"NET_NOMINAL_IMPORT: {token.Text} is declared here and also imported at offset {token.Offset}");
                written.Add(token with { Text = "." });
                written.Add(token with { Text = import.ExportedName ?? import.Name });
            }
            return written;
        }

        private bool HasPublicType(string kind, string name) =>
            templates.TryGetValue(name, out Template? template) ? template.Public && template.Kind.ToString().Equals(kind, StringComparison.OrdinalIgnoreCase)
            : enums.TryGetValue(name, out EnumDeclaration? choice) ? choice.Public && kind == "enum"
            : classes.TryGetValue(name, out Class? type) && type.Public && type.Interface == (kind == "interface") && type.Struct == (kind == "struct") && kind != "enum";

        // `define module M { ... }` means the same as `define module M as ... end`,
        // so every later pass sees only the second form.
        private static void WriteBracedModulesWithEnd(List<Token> all, int at)
        {
            for (; all[at].Text.Length != 0; at++)
            {
                if (all[at].Text != "{" || at < 3 || all[at - 2].Text != "module" || all[at - 3].Text is not ("define" or "pub")) continue;
                int close = at, open = 0;
                do
                {
                    if (all[close].Text.Length == 0)
                        throw new FormatException($"NET_NOMINAL_SYNTAX: module {all[at - 1].Text} has no closing brace at offset {all[at].Offset}");
                    open += all[close].Text == "{" ? 1 : all[close].Text == "}" ? -1 : 0;
                    close++;
                } while (open != 0);
                all[at] = all[at] with { Text = "as" };
                all[close - 1] = all[close - 1] with { Text = "end" };
                at = close - 1;
            }
        }

        // The index after a module's own `end`, when a module starts here. Bodies in
        // braces are skipped, so only `as` and `end` of declarations are counted.
        private static int? ModuleEnd(List<Token> all, int at, out string name)
        {
            name = "";
            if (all[at].Text != "define") return null;
            at++;
            if (all[at].Text == "pub") at++;
            if (all[at].Text != "module" || all[at + 1].Text.Length == 0 || all[at + 2].Text != "as") return null;
            name = all[at + 1].Text;
            int open = 1, braces = 0;
            for (at += 3; all[at].Text.Length != 0; at++)
                switch (all[at].Text)
                {
                    case "{": braces++; break;
                    case "}": braces--; break;
                    case "as" when braces == 0: open++; break;
                    case "end" when braces == 0:
                        if (--open == 0) return at + 1;
                        break;
                }
            return null;
        }

        private void SwitchScope(SourceScope scope, int at = 0)
        {
            currentScope = scope;
            tokens = scope.Tokens;
            index = at;
        }

        internal sealed record NominalType(string Name, NominalType? Argument = null, NominalType? Error = null, int Arity = 0)
        {
            internal bool Shared => Name == "Shared" && Argument is not null;
            /// <summary>An Array or a List: two types with one C# class.</summary>
            internal bool Array => Name is "Array" or "List" && Argument is not null;
            internal bool Inverted => Name == "InvertedArray" && Argument is not null;
            internal bool Row => Name.StartsWith(RowPrefix, StringComparison.Ordinal);
            internal bool Tuple => Name == "Tuple" && Argument is not null && Arity > 0;
            internal bool Product => Name == ProductName && Argument is not null && Arity > 0;
            internal bool IsTuple => Tuple || Product;
            internal IEnumerable<NominalType> Elements
            {
                get
                {
                    if (Tuple) for (int at = 0; at < Arity; at++) yield return Argument!;
                    if (!Product) yield break;
                    yield return Argument!;
                    for (NominalType? rest = Error; rest is not null; rest = rest.Error) yield return rest.Argument!;
                }
            }
            internal bool Option => Name == "Option" && Argument is not null;
            internal bool Result => Name == "Result" && Argument is not null && Error is not null;
            internal bool Future => Name is "Future" or "TaskFuture" && Argument is not null;
            internal bool Channel => Name == "Channel" && Argument is not null;
            internal bool ActorReference => Name.StartsWith("ActorRef:", StringComparison.Ordinal);
            internal bool Enum => Name.StartsWith(EnumPrefix, StringComparison.Ordinal);
            /// <summary>An enum with a field that has an owner, such as an object, an array or the enum itself.</summary>
            internal bool OwningEnum => Name.StartsWith(OwningEnumPrefix, StringComparison.Ordinal);
            internal bool EnumCase => Name.StartsWith(CasePrefix, StringComparison.Ordinal) || Name.StartsWith(OwningCasePrefix, StringComparison.Ordinal);
            internal bool Targets => Name == "ActorTargets";
            internal bool Function => Name == FunctionTypeName && Argument is not null && !Sendable;
            internal bool Suspends => Function && Arity == 1;
            /// <summary>`Sendable&lt;fnc(A) -> B>`: a copyable function that several tasks may call at once.</summary>
            internal bool Sendable => Name == FunctionTypeName && Arity == 2;
            internal bool Callable => Function || Sendable;
            internal bool Scalar => Argument is null && Name is "int" or "double" or "bool" or "String";
            internal bool Void => Name == "void" && Argument is null;
            internal bool Copy => Scalar || ActorReference || Enum || Name.StartsWith(CasePrefix, StringComparison.Ordinal) || Targets || Name == "DeliveryReport" || Channel || Sendable || Tuple && Argument!.Scalar ||
                Product && Elements.All(element => element.Copy);
            internal bool Owned => !Copy && !Void;
        }

        private static readonly NominalType Int = new("int");
        private static readonly NominalType Bool = new("bool");
        private static readonly NominalType Void = new("void");
        private static readonly NominalType Text = new("String");
        private static readonly NominalType ErrorValue = new("Error");
        private static readonly NominalType IoErrorValue = new("IoError");
        private bool usesProcessIo;
        private bool UsesSourceRuntime => usesHttp || usesProcessIo || usesLocalActors || usesTasks;

        private enum Access { Value, Place, Owned, Borrow }
        private enum ParameterMode { Value, Borrow, MutBorrow, Take, ImplicitTake, TerminalExchange }
        private enum CallLabelKind { None, Ordinal, Declaration }
        private sealed record Field(string Name, NominalType Type, bool Public, bool Rebind, bool Writable, string? Default,
            bool FreshNominalDefault = false);
        private sealed record Method(string Name, string Unit, string? Owner, bool Public, bool MutableReceiver, bool Routine,
            NominalType Result, IReadOnlyList<Parameter> Parameters, int BodyStart, int BodyEnd,
            bool Constructor = false, bool Static = false, bool ExpressionBody = false,
            bool Suspend = false, string? ActorKey = null, bool SignatureOnly = false,
            bool ActorHook = false, bool StateRead = false, bool StateWrite = false, bool ActorHelper = false,
            LifetimeSelector? NamedLifetime = null, ReturnedFieldLoan? FieldLoan = null, bool PlainReceiver = false,
            IReadOnlyDictionary<string, NominalType>? TypeArguments = null, Method? Original = null);
        private sealed class Class(string name, string unit, bool isPublic, bool interfaceType = false, bool actorState = false)
        {
            internal string Name { get; } = name;
            internal string Unit { get; } = unit;
            internal bool Public { get; } = isPublic;
            internal bool Interface { get; } = interfaceType;
            internal bool ActorState { get; } = actorState;
            internal bool NativeState { get; init; }
            internal bool Struct { get; init; }
            /// <summary>For the rows of an InvertedArray: the class they are objects of.</summary>
            internal string? RowOf { get; init; }
            /// <summary>What a generic class's type parameters stand for in this instance.</summary>
            internal IReadOnlyDictionary<string, NominalType>? TypeArguments { get; init; }
            /// <summary>What a migration block reads: the stored values of one version's fields.</summary>
            internal bool StoredState { get; init; }
            internal List<Field> Fields { get; } = [];
            internal List<Method> Constructors { get; } = [];
            internal List<NominalType> Interfaces { get; } = [];
            internal Dictionary<string, List<Method>> Methods { get; } = new(StringComparer.Ordinal);
            /// <summary>Methods with type parameters of their own.</summary>
            internal Dictionary<string, List<Template>> GenericMethods { get; } = new(StringComparer.Ordinal);
            /// <summary>Those of them that change the object.</summary>
            internal HashSet<Template> WritingGenerics { get; } = new(ReferenceEqualityComparer.Instance);
        }

        internal sealed class Binding(string name, NominalType type, bool owns, bool mutable,
            bool writable, Loan? loan = null, int ordinal = 0, bool responseFuture = false)
        {
            internal string Name { get; } = name;
            internal int Ordinal { get; } = ordinal;
            internal string Code { get; } = BindingIdentifier(name, ordinal);
            internal NominalType Type { get; } = type;
            // A local that is declared as an owner. While it borrows through an arrow it owns nothing.
            internal bool DeclaredOwner { get; } = owns;
            internal bool Owns => DeclaredOwner && Held.Count == 0 && !KeptByLambda;
            internal bool Mutable { get; } = mutable;
            internal bool Writable => writable && Held.Count == 0;
            internal IReadOnlyList<Loan> Held { get; private set; } = [];
            internal bool MayOwn { get; private set; } = owns;
            internal Loan? Loan { get; } = loan;
            internal bool ResponseFuture { get; } = responseFuture;
            private bool live = true;
            internal bool Live { get => live; set => live = Pending = value; }
            /// <summary>On some path to here it still holds its value.</summary>
            internal bool Pending { get; set; } = true;
            internal bool SelectedValueLive { get; set; } = true;
            /// <summary>`drop!` ended this name for good. After take! it can get a new value.</summary>
            internal bool Dropped { get; set; }
            /// <summary>A lambda that changes this variable owns it now.</summary>
            internal bool TakenByLambda { get; set; }
            /// <summary>A lambda keeps this object, so its body can only lend it.</summary>
            internal bool KeptByLambda { get; init; }
            /// <summary>The object went into a lambda, which explains why the name is dead.</summary>
            internal bool MovedIntoLambda { get; set; }
            internal HashSet<string> MovedProjections { get; } = new(StringComparer.Ordinal);

            internal void Borrow(Loan loan) { Held = [loan]; MayOwn = false; Live = true; MovedProjections.Clear(); }
            internal void Own() { Held = []; MayOwn = DeclaredOwner; Live = true; MovedIntoLambda = false; MovedProjections.Clear(); }
            internal void RestoreLoans(IReadOnlyList<Loan> held, bool mayOwn) { Held = held; MayOwn = mayOwn; }
        }

        internal sealed class Loan(Binding root, string path, bool mutable, bool returnedRead = false)
        {
            internal Binding Root { get; } = root;
            internal string Path { get; } = path;
            internal bool Mutable { get; } = mutable;
            internal bool ReturnedRead { get; } = returnedRead;
            // Synthetic iteration and temporary call loans have no lexical
            // borrower. Their authority cannot expire via local liveness.
            internal Binding? Borrower { get; set; }
            internal bool Active => Borrower?.Live != false;
        }

        private sealed record Value(NominalType Type, Access Mode, string Code, Binding? Binding = null,
            bool Writable = false, bool Rebind = false, string Path = "", string? ImmediateAwait = null,
            bool ResponseFuture = false, string? MoveCode = null, bool BorrowedResponseFuture = false,
            bool RequiresImmediateAwait = false, bool IndependentScalarTimer = false, int ReportOwner = 0,
            bool ExplicitBorrow = false, bool ReturnedReadBorrow = false, bool ReadonlyIntermediate = false,
            bool ExplicitOwnershipTransfer = false, RowPlace? Row = null, IReadOnlyList<Loan>? LambdaLoans = null,
            bool StartedCall = false, (Value List, string Index)? Element = null, string? MustAwait = null);

        private readonly Dictionary<string, Class> classes = new(StringComparer.Ordinal);
        private readonly Dictionary<string, Method> functions = new(StringComparer.Ordinal);
        private readonly List<Dictionary<string, Binding>> scopes = [];
        private readonly List<Loan> callLoans = [];
        internal sealed record CallTemporary(Binding? BorrowedOwner, int TransferredOwner);
        private readonly List<CallTemporary> callTemporaries = [];
        private readonly List<Loan> localLoans = [];
        private IEnumerable<Loan> ActiveLocalLoans => localLoans.Where(loan => loan.Active).Concat(ArrowLoans);
        private bool HasActiveLocalLoans => ActiveLocalLoans.Any(loan => !hiddenLoans.Contains(loan));
        private bool HasCallLoans => callLoans.Any(loan => !hiddenLoans.Contains(loan));
        private int nonRetiringFlowDepth;
        private readonly List<LoopFlow> loops = [];
        private readonly List<Dictionary<Binding, BindingLiveness>> exceptionalFlows = [];
        private int loopBreakFloor;
        private bool inFinally;
        private NominalType? expectedExpression;
        private Binding? selfBinding;
        private readonly HashSet<string> initializedFields = new(StringComparer.Ordinal);
        private bool initializingField;
        private int nextBinding;
        private StringBuilder output = new();
        private Method? method;
        private int index;
        private int depth;
        private int emittedStatements;
        private Token Current => tokens[index];

        private FormatException Error(string code, string message) =>
            new($"NET_NOMINAL_{code}: {currentScope.Unit.Identity}: {message} at offset {Current.Offset}");

        private static string TypeIdentifier(string name) => "Class_" + name;
        private static string FunctionIdentifier(string name) => "Call_" + name;
        private static string FieldIdentifier(string name) => "Field_" + name;
        private static string BindingIdentifier(string name) => "Local_" + name;
        private static string BindingIdentifier(string name, int ordinal) =>
            BindingIdentifier(name) + "_" + ordinal.ToString(CultureInfo.InvariantCulture);

        private bool Take(string text)
        {
            if (Current.Text != text) return false;
            index++;
            return true;
        }

        private void Expect(string text)
        {
            if (!Take(text)) throw Error("SYNTAX", $"expected '{text}', found '{Current.Text}'");
        }

        // A whole path is one token by now (JoinModulePaths). Each component has
        // to be a name on its own.
        private string ModuleName()
        {
            Token path = Current;
            foreach (string component in path.Text.Split('.'))
            {
                tokens[index] = path with { Text = component };
                Name();
                index--;
            }
            tokens[index] = path;
            index++;
            return path.Text;
        }

        // Known module paths qualify names like any other module name.
        private string QualifierOrName() =>
            Current.Text.Contains('.') && currentScope.Imports.ContainsKey(Current.Text) ? tokens[index++].Text : Name();

        private string Name()
        {
            string word = Current.Text;
            // `shared` and `untrusted` are words of an actor header only. After a dot, the reader
            // of the member reports a name that nothing can have.
            bool allowed = word is "shared" or "untrusted" ||
                (word is "do" or "done") && (tokens[index + 1].Text is "(" or "<") ||
                index > 0 && tokens[index - 1].Text == ".";
            if (ModuleKeywords.Contains(word) && !allowed)
                throw Error("NAME", "E_RESERVED: expected an unreserved source identifier, and '" + word + "' is a reserved word");
            if (word.Length is < 1 or > 128 ||
                !(char.IsAsciiLetter(word[0]) || word[0] == '_') ||
                word.Any(c => !(char.IsAsciiLetterOrDigit(c) || c is '_' or Mark)) ||
                PrimitiveSpelling.IsSized(word) ||
                word is "self" or "new" or "val" or "let" or "const" or "int" or "bool" or "void" or "String" or "string" or
                    "define" or "class" or "pub" or "private" or "return" or "fnc" or "mtd" or "as" or
                    "end" or "mut" or "if" or "then" or "else" or "fi" or "true" or "false" or
                    "Shared" or "Array" or "Option" or "Result" or "Some" or "None" or "Ok" or "Err" or "is" or "eq" or "neq" or "set")
                throw Error("NAME", "expected an unreserved source identifier");
            index++;
            return word;
        }

        // `assert.true`: a function of a module can have one of these two names.
        private string MemberName() => Take("true") ? "true" : Take("false") ? "false" : Name();

        private NominalType ReadType()
        {
            NominalType type = ReadSingleType();
            while (Take("|")) type = new NominalType("Union", type, ReadSingleType());
            return type;
        }

        private NominalType ReadSingleType()
        {
            bool resultPosition = afterResult;
            afterResult = false;
            if (typeArguments is not null && typeArguments.TryGetValue(Current.Text, out NominalType? argument))
            {
                index++;
                return argument;
            }
            if (AtFunctionType() && TryReadFunctionType(resultPosition, out NominalType function)) return function;
            if (TryReadAlias(out NominalType named)) return named;
            if (Take("("))
            {
                var elements = new List<NominalType>();
                do { elements.Add(ReadType()); } while (Take(","));
                Expect(")");
                return ProductType(elements);
            }
            if (Take("int")) return Int;
            if (Take("double") || Take("f64")) return Double;
            if (Take("bool") || Take("boolean")) return Bool;
            if (Take("void")) return Void;
            if (Take("String") || Take("string")) return Text;
            if (Take("Error")) return ErrorValue;
            if (Take("IoError")) return IoErrorValue;
            if (Take("RequestError")) return RequestErrorType;
            if (Current.Text == "ProtocolHandle" && tokens[index + 1].Text == "<" && Take("ProtocolHandle")) return ReadProtocolHandle();
            if (Take("Bytes")) return BytesType;
            if (Take("NioListener")) return NioListener;
            if (Take("NioConnection")) return NioConnection;
            if (Take("NioReader")) return NioReader;
            if (Take("NioWriter")) return NioWriter;
            if (TryReadHttpClientType(out NominalType clientType)) return clientType;
            if (TryReadProcessType(out NominalType processType)) return processType;
            if (Take("ActorRef"))
            {
                Expect("<"); string actor = NominalName(); Expect(">");
                if (!localActors.ContainsKey(actor) && !mailActorKeys.Contains(actor)) throw Error("ACTOR", "unknown typed actor reference " + actor);
                return LocalActorReference(actor);
            }
            if (Current.Text is "Array" or "Option" or "Result" or "Future" or "TaskFuture" or "ActorMail" or "UnaryRequest" or "Channel" or "TryWriteResult" || AtListType ||
                Current.Text == "InvertedArray" && tokens[index + 1].Text == "<")
            {
                string generic = Current.Text;
                index++;
                Expect("<");
                NominalType first = ReadType();
                NominalType? second = null;
                if (generic == "Result")
                {
                    Expect(",");
                    second = ReadType();
                }
                Expect(">");
                return new NominalType(generic, first, second);
            }
            if (Current.Text is "HttpExchange" or "HttpHandler" or "HttpServer" or "HttpResponse" or "HttpRequest")
            {
                string native = Current.Text;
                index++;
                return new NominalType(native);
            }
            if (Take("Shared"))
            {
                Expect("<");
                string target = NominalName();
                Expect(">");
                return new NominalType("Shared", new NominalType(target));
            }
            if (TryReadTargetType(out NominalType targetType)) return targetType;
            if (Current.Text is "Ack" or "SendError" && mailActorKeys.Count != 0 && !classes.ContainsKey(currentScope.Canonical(Current.Text)))
                return Take("Ack") ? SendAckType : Take("SendError") ? SendErrorType : throw Error("TYPE", "send result type");
            if (tokens[index + 1].Text != "." && FindEnum(Current.Text) is { } declaredEnum)
            {
                index++;
                return EnumType(declaredEnum);
            }
            string nominal = NominalName();
            if (enums.TryGetValue(nominal, out EnumDeclaration? importedEnum))
                return importedEnum.Public ? EnumType(importedEnum) : throw Error("VISIBILITY", "private imported enum");
            if (IsTemplate(nominal, TemplateKind.Enum))
                return GenericEnumType(nominal);
            if (templates.TryGetValue(nominal, out Template? template) && template.Kind != TemplateKind.Function) return InstantiateType(nominal, template);
            return new NominalType(nominal);
        }

        private string NominalName()
        {
            if (TryReadAlias(out NominalType alias))
                return alias.Argument is null && !alias.Copy && !alias.Void ? alias.Name : throw Error("TYPE", "expected the name of a class");
            string name = QualifierOrName();
            if (!Take(".")) return currentScope.Canonical(name);
            if (!currentScope.Imports.TryGetValue(name, out ResolvedSourceImport? imported) ||
                !imported.Import.Qualifies)
                throw Error("IMPORT", "a qualified type needs an import of its module or namespace");
            return sourceByIdentity[imported.TargetIdentity].Canonical(Name());
        }

        private string TypeCode(NominalType type) => type switch
        {
            { Name: "@lifetime-type", Argument: null } => "__LifetimeType",
            { Name: "int", Argument: null } => "long",
            { Name: "double", Argument: null } => "double",
            { Name: "bool", Argument: null } => "bool",
            { Name: "void", Argument: null } => "void",
            { Name: "String", Argument: null } => "string",
            { Callable: true } => FunctionTypeCode(type),
            { Name: "Error", Argument: null } => "Ores.Net.Runtime.GuestError",
            _ when IsErrorClass(type) => "Ores.Net.Runtime.GuestError",
            { Name: "IoError", Argument: null } => "Ores.Net.Runtime.Http.SourceIoError",
            { Name: "RequestError" } => "SourceRequestError",
            { Name: "$SendAck" } => "SourceSendAck",
            { Name: "$SendError" } => "SourceSendError",
            { Name: var name } when name.StartsWith("ActorRef:", StringComparison.Ordinal) =>
                mailActorKeys.Contains(name["ActorRef:".Length..]) ? "SourceMailActorRef" :
                IsStageActor(name["ActorRef:".Length..]) ? "SourceStageActorRef" : "SourceLocalActorRef",
            { Enum: true } or { OwningEnum: true } or { EnumCase: true } => EnumIdentifier(EnumOf(type).Key),
            { Name: "ActorTargets" } => "SourceActorTargets",
            { Name: "ActorTargetsBuilder" } => "SourceActorTargetsBuilder",
            { Name: "ActorSlot" } => "SourceMailActorSlot",
            { Name: "DeliveryReport" } => "SourceDeliveryReport",
            { Name: "UnaryRequest", Argument: { } payload } => $"IGuestUnaryRequest<{TypeCode(payload)}>",
            { Name: "ActorPipeGraph" } => "SourceActorPipeGraph",
            { Name: "Stream", Argument: { } payload } => $"SourcePullStream<{TypeCode(payload)}>",
            { Name: "Observable", Argument: { } payload } => $"SourceObservable<{TypeCode(payload)}>",
            { Name: "Flow", Argument: { } payload } => $"SourceFlow<{TypeCode(payload)}>",
            { Name: "FlowSubscription", Argument: { } payload } => $"SourceFlowSubscription<{TypeCode(payload)}>",
            { Name: "Bytes" } => "SourceBytes",
            { Name: "NioListener" } => "SourceNioListener",
            { Name: "NioConnection" } => "SourceNioConnection",
            { Name: "NioReader" } => "SourceNioReader",
            { Name: "NioWriter" } => "SourceNioWriter",
            { Name: "NioSplit" } => "SourceNioSplit",
            { Name: "SourceClientResponse" } => "SourceClientResponse",
            { Name: "SourceClientBody" } => "SourceClientBody",
            { Name: "SourceTextTail" } => "SourceTextTail",
            { Name: "SourceSqliteConnection" } => "SourceSqliteConnection",
            { Name: "SourceSqliteStatement" } => "SourceSqliteStatement",
            { Name: "DbError" } => "SourceDbError",
            { Name: "SelectPlan" } => "SourceSelectPlan",
            { Name: "SelectResult" } => "GuestSelectResult",
            { Name: "Shared", Argument: { } target } => $"SharedIdentity<{TypeIdentifier(target.Name)}>",
            { Name: "Array" or "List", Argument: { } element } => $"GuestArray<{TypeCode(element)}>",
            { Inverted: true } => StoreIdentifier(type.Argument!.Name),
            { Name: "Tuple", Argument: { } element, Arity: > 0 } =>
                $"GuestTuple{type.Arity}<{TypeCode(element)}>",
            { Product: true } => ProductTypeCode(type, TypeCode),
            { Name: "Option", Argument: { } element } => $"GuestOption<{TypeCode(element)}>",
            { Name: "Result", Argument: { } success, Error: { } failure } =>
                $"GuestResult<{(success.Void ? "GuestUnit" : TypeCode(success))}, {TypeCode(failure)}>",
            { Name: "Future", Argument: { } payload } => payload.Void
                ? "Ores.Net.Runtime.Http.SourceVoidReady" : $"Ores.Net.Runtime.Http.SourceTaskReady<{TypeCode(payload)}>",
            { Name: CreatedThread, Argument: { } payload } => $"SourceThread<{TaskPayloadCode(payload)}>",
            { Name: StartedThread, Argument: { } payload } => $"SourceThreadHandle<{TaskPayloadCode(payload)}>",
            { Name: "TaskFuture", Argument: { } payload } => $"SourceTaskHandle<{TaskPayloadCode(payload)}>",
            { Name: "TryWriteResult", Argument: { } payload } => $"SourceTryWriteResult<{TypeCode(payload)}>",
            { Name: "Channel", Argument: { } payload } => $"SourceChannel<{TypeCode(payload)}>",
            { Name: "HttpExchange" } => "SourceHttpExchange",
            { Name: "HttpHandler" } => "SourceHttpHandler",
            { Name: "HttpServer" } => "SourceHttpListener",
            { Name: "HttpResponse" } => "ActorHttpResponse",
            { Name: "ActorMail" } when InMailActor => "SourceMail",
            { Name: "ActorMail" } when InStageActor => "SourceStageMail",
            { Name: "ActorMail", Argument: { Name: "HttpRequest" } } => "SourceUnaryHttpMail",
            { Name: "HttpRequest" } => "SourceUnaryHttpRequest",
            { Name: "ActorMail", Argument: { Name: "String" } } or { Name: "HttpTicket" } => "SourceHttpMail",
            { Name: "ActorMail" } => "SourceLocalActorMail",
            _ => TypeIdentifier(type.Name)
        };

        private void ValidateType(NominalType type, bool allowVoid = false)
        {
            if (IsThread(type) || type.OwningEnum) return;
            RefuseKeptHandles(type);
            if (IsStreamType(type)) { if (type.Argument is { } payload) ValidateType(payload); usesProcessIo = true; return; }
            if (type.Callable)
            {
                ValidateType(type.Argument!, allowVoid: true);
                foreach (NominalType parameter in ParameterTypes(type)) ValidateType(parameter);
                return;
            }
            if (type.Product)
            {
                foreach (NominalType element in type.Elements) ValidateType(element);
                return;
            }
            if (type.Argument is { Function: true } && !type.Option && !type.Result && !type.Array)
                throw Error("FUNCTION", "a function value cannot be sent, shared or awaited: " + DescribeType(type));
            if (type.Channel || type.Name == "TryWriteResult") { ValidateType(type.Argument!); usesProcessIo = true; return; }
            if (type.Copy || IsTargetNativeType(type) || type == ErrorValue || type == SendAckType || type == SendErrorType || allowVoid && type.Void) return;
            if (type == IoErrorValue)
            {
                usesProcessIo = true;
                return;
            }
            if (type == RequestErrorType || type.Name == "ActorMail" || type.Name == "UnaryRequest" || type.Name == "Union")
            {
                if (type == RequestErrorType) { usesLocalActors = true; return; }
                if (type.Name == "ActorMail" && (type.Argument == Text || type.Argument?.Name == "HttpRequest")) { usesHttp = true; return; }
                ValidateType(type.Argument!);
                if (type.Name == "Union") ValidateType(type.Error!);
                return;
            }
            if (type == BytesType) { usesBytes = true; return; }
            if (IsNioType(type)) { usesNetwork = true; usesProcessIo = true; return; }
            if (IsHttpClientType(type)) { usesOutboundHttp = true; usesProcessIo = true; return; }
            if (IsProcessNativeType(type)) { usesProcessIo = true; return; }
            if (type.Name is "HttpExchange" or "HttpHandler" or "HttpServer" or "HttpResponse" or "HttpRequest" or "HttpTicket")
            {
                usesHttp = true;
                return;
            }
            if (type.Name == "ActorMail" && (type.Argument == Text || type.Argument?.Name == "HttpRequest"))
            {
                usesHttp = true;
                return;
            }
            if (type.Future)
            {
                ValidateType(type.Argument!, allowVoid: true);
                return;
            }
            if (type.Inverted) { ValidateStore(type); return; }
            if (type.Array || type.Option || type.Result)
            {
                if (type.Array) RefuseInvertedRows(type);
                ValidateType(type.Argument!, allowVoid: type.Result);
                if (type.Result) ValidateType(type.Error!);
                return;
            }
            if (IsErrorClass(type))
            {
                ErrorClass error = errorClasses[type.Name];
                if (error.Scope != currentScope && !error.Public && !FromTypeArgument(type))
                    throw Error("VISIBILITY", "private imported error class " + error.Name);
                return;
            }
            NominalType nominal = type.Shared ? type.Argument! : type;
            if (nominal.Argument is not null || !classes.TryGetValue(nominal.Name, out Class? declaration))
                throw Error("TYPE", "unknown nominal type " + nominal.Name);
            if (declaration.ActorState)
                throw Error("STATE", "sealed actor state is accessible only under handle_state");
            if (declaration.Unit != currentScope.Unit.Identity && !declaration.Public && !FromTypeArgument(nominal))
                throw Error("VISIBILITY", "private imported nominal type " + nominal.Name);
        }

        private string ReadTextLiteral()
        {
            if (!Current.Text.StartsWith('"'))
                throw Error("TEXT", "expected a quoted String literal");
            try
            {
                var reader = new Utf8JsonReader(Encoding.UTF8.GetBytes(Current.Text));
                if (!reader.Read() || reader.TokenType != JsonTokenType.String)
                    throw Error("TEXT", "invalid String literal");
                string literal = reader.GetString()!;
                index++;
                return "\"" + JsonEncodedText.Encode(literal) + "\"";
            }
            catch (JsonException)
            {
                throw Error("TEXT", "invalid String escape");
            }
        }

        private string FieldDefault(NominalType type)
        {
            if (type.Channel)
            {
                if (ReadType() != type) throw Error("INIT", "channel field initializer type mismatch");
                Expect("."); Expect("bounded"); Expect("(");
                if (!ReadInteger(false, out string? capacity) ||
                    !long.TryParse(capacity!.TrimEnd('L'), NumberStyles.None, CultureInfo.InvariantCulture, out long count) ||
                    count is < 1 or > 65536)
                    throw Error("INIT", "channel field capacity requires a bounded positive integer literal");
                Expect(")");
                return $"SourceHttpEnvironment.CreateChannel<{TypeCode(type.Argument!)}>({capacity})";
            }
            if ((type.Array || type.Inverted) && Take("new"))
            {
                NominalType allocated = ReadType();
                if (allocated != type) throw Error("INIT", "array field initializer type mismatch");
                Expect("("); Expect(")");
                return $"new {TypeCode(type)}()";
            }
            if (type.Enum || type.OwningEnum)
            {
                EnumDeclaration declared = EnumOf(type);
                string named = instanceOf.GetValueOrDefault(declared.Key, declared.Key);
                if (currentScope.Imports.ContainsKey(Current.Text)) { index++; Expect("."); }
                if (named != currentScope.Canonical(Current.Text) && named != Current.Text &&
                    (declared.Unit.Length == 0 || named != sourceByIdentity[declared.Unit].Canonical(Current.Text)))
                    throw Error("TYPE", "initializer names another enum");
                index++;
                if (Current.Text == "<" && GenericEnumType(named) != type)
                    throw Error("TYPE", "initializer names another enum");
                return EnumLiteral(declared, constant: true).Code;
            }
            if (type.Option && Take("None")) return $"{TypeCode(type)}.None()";
            if (type.Option && Take("Some"))
            {
                Expect("(");
                string held = FieldDefault(type.Argument!);
                Expect(")");
                return $"{TypeCode(type)}.Some({held})";
            }
            if (type == Text) return ReadTextLiteral();
            if (type.Array)
            {
                Expect("new");
                if (ReadType() != type) throw Error("TYPE", "array field initializer type differs");
                Expect("("); Expect(")");
                return $"new {TypeCode(type)}()";
            }
            if (type == Bool)
            {
                if (Take("true")) return "true";
                if (Take("false")) return "false";
                throw Error("TYPE", "bool field default must be bool");
            }
            bool negative = Take("-");
            if (type == Double && ReadDouble(out string? real)) return (negative ? "-" : "") + real;
            if (type != Int || !ReadInteger(negative, out string? value))
                throw Error("INIT", "immutable field default requires a scalar literal");
            return value!;
        }

        private bool ReadInteger(bool negative, out string? result)
        {
            string raw = Current.Text.Replace("_", "", StringComparison.Ordinal);
            if (raw.Length != 0 && raw.All(char.IsAsciiDigit) &&
                long.TryParse((negative ? "-" : "") + raw, NumberStyles.AllowLeadingSign,
                    CultureInfo.InvariantCulture, out long number))
            {
                index++;
                result = number == long.MinValue
                    ? "long.MinValue"
                    : number.ToString(CultureInfo.InvariantCulture) + "L";
                return true;
            }
            result = null;
            return false;
        }

        private void ReadClass(bool isPublic)
        {
            Expect("class");
            string name = currentScope.Canonical(Name());
            if (IsTemplate(name, TemplateKind.Class)) { SkipTypeDeclaration(name); return; }
            if (TryReadErrorClass(name, isPublic)) return;
            var owner = new Class(name, currentScope.Unit.Identity, isPublic);
            if (errorClasses.ContainsKey(name) || !classes.TryAdd(name, owner)) throw Error("DUPLICATE", "class " + name);
            ReadClassBody(owner);
        }

        private void ReadClassBody(Class owner)
        {
            if (Take("implements"))
            {
                do { owner.Interfaces.Add(ReadType()); } while (Take(","));
            }
            Expect("as");
            while (!Take("end"))
            {
                bool publicMember = Take("pub");
                if (!publicMember) Take("private");
                bool fixedField = Take("val") || Take("final") || Take("const");
                bool mutableField = !fixedField && Take("let");
                if (fixedField || mutableField)
                {
                    bool mutableAccess = Take("mut");
                    NominalType type = ReadType();
                    string fieldName = Name();
                    string? initial = null;
                    bool nominalDefault = false;
                    if (Take("="))
                    {
                        nominalDefault = Current.Text == "new" && !type.Array && !type.Inverted && !type.Scalar;
                        initial = nominalDefault ? ReadNominalFieldDefault(type) : FieldDefault(type);
                    }
                    Expect(";");
                    if (owner.Fields.Any(field => field.Name == fieldName) || owner.Methods.ContainsKey(fieldName))
                        throw Error("DUPLICATE", "field " + fieldName);
                    // A rebindable field slot does not by itself grant writes
                    // to the referenced object. Only explicit mut does so.
                    owner.Fields.Add(new Field(fieldName, type, publicMember, mutableField, mutableAccess, initial, nominalDefault));
                    continue;
                }
                if (Current.Text == "constructor")
                {
                    Method constructor = ReadMethod(owner.Name, publicMember, constructor: true);
                    if (owner.Constructors.Any(existing => existing.Parameters.Count == constructor.Parameters.Count))
                        throw Error("OVERLOAD", "same-arity constructor overloads require type-directed resolution");
                    owner.Constructors.Add(constructor);
                    continue;
                }
                bool suspendsMember = Take("susp") || Take("suspends") || Take("async");
                bool staticMember = Take("static");
                if (staticMember) Expect("fnc");
                else if (!Take("mtd")) Take("fnc");
                if (AtGenericMethod) { ReadGenericMethod(owner, publicMember, staticMember, suspendsMember); continue; }
                AddMember(owner, ReadMethod(owner.Name, publicMember, staticMethod: staticMember, suspend: suspendsMember));
            }
            CheckGenericOverloads(owner);
        }

        // `a: int` rather than `int a`, after any `mut` or `rebind`.
        private static bool NameFirst(List<Token> source, int at) => at + 1 < source.Count && source[at + 1].Text == ":";

        private Method ReadMethod(string? owner, bool isPublic, bool routine = false,
            bool constructor = false, bool staticMethod = false, bool suspend = false,
            string? actorKey = null, bool signatureOnly = false, bool actorHook = false, string? named = null,
            Parameter? receiver = null)
        {
            string name;
            if (constructor) { Expect("constructor"); name = "constructor"; }
            else if (named is not null) name = named;
            else name = owner is not null && Take("set") ? "set" : owner is null && currentScope.ModuleName is not null ? MemberName() : Name();
            if (Current.Text == "<" && (owner is not null || actorKey is not null) && tokens[index + 1].Text is not ("lt" or "lifetime"))
                throw Error("GENERIC", $"{name} cannot have type parameters; only functions and methods written inside a class can");
            if (Current.Text == "<")
                return ReadLifetimeSelector(name, owner, isPublic, routine, constructor, staticMethod, suspend,
                    actorKey, signatureOnly);
            Expect("(");
            bool mutableReceiver = constructor;
            bool receiverOnly = false, plainReceiver = owner is not null && !constructor && !staticMethod;
            if (owner is not null && !constructor && !staticMethod && (Current.Text == "self" ||
                Current.Text == "mut" && index + 1 < tokens.Count && tokens[index + 1].Text == "self"))
            {
                plainReceiver = false;
                mutableReceiver = Take("mut");
                Expect("self");
                if (Take(")"))
                {
                    // Both the receiver-then-formals and unified receiver
                    // forms resolve to the same typed callable.
                    receiverOnly = !Take("(");
                }
                else Expect(",");
            }
            List<Parameter> parameters = receiver is null ? [] : [receiver];
            if (!receiverOnly && !Take(")"))
            {
                do
                {
                    // `rebind` is a type name when only a formal name follows it,
                    // and a formal name when a `:` does.
                    bool rebind = Current.Text == "rebind" && !NameFirst(tokens, index) && index + 2 < tokens.Count &&
                        tokens[index + 2].Text is not ("," or ")");
                    if (rebind)
                    {
                        index++;
                        if (Current.Text is "take!" or "borrow!" or "share!" or "copy!")
                            throw Error("SIGNATURE", "an ownership operator belongs at the call, not in a rebind formal");
                    }
                    bool take = Take("take!");
                    bool borrow = !take && Take("borrow!");
                    bool mutable = Take("mut");
                    // `mut Cell c` and `mut c: Cell` are the same formal.
                    int nameAt = index;
                    bool nameFirst = NameFirst(tokens, index);
                    string parameterName = nameFirst ? Name() : "";
                    if (nameFirst) Expect(":");
                    NominalType type = ReadType();
                    if (!nameFirst)
                    {
                        if (Take("mut")) mutable = true;
                        nameAt = index;
                    }
                    if (mutable && (type.Scalar || type.Shared))
                        throw Error("BORROW", "mutable loan requires an exclusively owned mutable referent");
                    if (type.Copy && (take || borrow) && typeArguments is null)
                        throw Error("BORROW", "scalar formals take value copies");
                    string? transfer = !type.Copy && !take && !borrow && (mutable || rebind) ? TransferKey(nameAt) : null;
                    if (!nameFirst) parameterName = Name();
                    if (parameters.Any(parameter => parameter.Name == parameterName))
                        throw Error("DUPLICATE", "parameter " + parameterName);
                    // Without a body nothing shows whether `rebind` keeps the value.
                    string? alwaysGiven = transfer is null ? null
                        : signatureOnly && rebind ? $"through an interface, rebind parameter {parameterName} always receives the value"
                        : suspend && mutable ? $"a loan to mut parameter {parameterName} cannot cross a suspension"
                        : suspend && actorKey is not null ? $"a loan to parameter {parameterName} of an actor method cannot cross a suspension"
                        : null;
                    bool keeps = take || alwaysGiven is not null || transfer is not null && keptParameters.Contains(transfer);
                    parameters.Add(new Parameter(parameterName, type,
                        type.Copy ? ParameterMode.Value : keeps ? ParameterMode.Take :
                            mutable ? ParameterMode.MutBorrow : ParameterMode.Borrow,
                        Transfer: transfer, Rebind: rebind, Writable: take || mutable, AlwaysGiven: alwaysGiven));
                } while (Take(","));
                Expect(")");
            }
            NominalType result = Void;
            if (!constructor && !(actorHook && name == "init" && Current.Text is "using" or "{"))
            {
                if (!Take(":")) Expect("->");
                if (Take("Borrow"))
                {
                    Expect("<");
                    NominalType referent = ReadType();
                    Expect(">");
                    return ReadReturnedFieldLoan(name, referent, parameters, owner, isPublic, mutableReceiver,
                        routine, constructor, staticMethod, suspend, actorKey, signatureOnly);
                }
                afterResult = true;
                result = ReadType();
            }
            // A suspended invocation needs a retained exclusive-loan proof.
            // Synchronous callables can still return independent owned futures.
            if (suspend && parameters.Any(parameter => parameter.Mode == ParameterMode.MutBorrow))
                throw Error("BORROW", "suspended callable cannot retain an exclusive formal loan");
            bool stateRead = false, stateWrite = false;
            if (Take("using"))
            {
                if (actorKey is null) throw Error("STATE", "state authority requires a declared actor hook");
                do
                {
                    Expect("state"); Expect(".");
                    if (Take("read")) stateRead = true;
                    else if (Take("write")) stateWrite = true;
                    else throw Error("STATE", "unknown actor state effect");
                } while (Take(","));
            }
            if (signatureOnly)
            {
                Expect(";");
                return new Method(name, currentScope.Unit.Identity, owner, isPublic, mutableReceiver, routine,
                    result, parameters, index, index, Suspend: suspend, SignatureOnly: true, ActorHook: actorHook, StateRead: stateRead, StateWrite: stateWrite, TypeArguments: typeArguments);
            }
            if (!constructor && Take("->"))
            {
                int expressionStart = index;
                while (Current.Text != ";")
                {
                    if (Current.Text.Length == 0)
                        throw Error("SYNTAX", "unterminated expression body");
                    index++;
                }
                int expressionEnd = index;
                Expect(";");
                return new Method(name, currentScope.Unit.Identity, owner, isPublic, mutableReceiver, routine,
                    result, parameters, expressionStart, expressionEnd, Static: staticMethod, ExpressionBody: true,
                    Suspend: suspend, ActorKey: actorKey, ActorHook: actorHook, StateRead: stateRead, StateWrite: stateWrite, TypeArguments: typeArguments, PlainReceiver: plainReceiver);
            }
            Expect("{");
            int start = index;
            int nested = 1;
            while (nested != 0)
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated callable body");
                if (Take("{"))
                {
                    if (++nested > MaxDepth) throw Error("LIMIT", "body nesting");
                }
                else if (Take("}")) nested--;
                else index++;
            }
            return new Method(name, currentScope.Unit.Identity, owner, isPublic, mutableReceiver, routine,
                result, parameters, start, index - 1, Constructor: constructor, Static: staticMethod,
                Suspend: suspend, ActorKey: actorKey, ActorHook: actorHook, StateRead: stateRead, StateWrite: stateWrite, TypeArguments: typeArguments, PlainReceiver: plainReceiver);
        }

        private void AddMember(Class owner, Method member)
        {
            if (owner.Fields.Any(field => field.Name == member.Name))
                throw Error("DUPLICATE", "member " + member.Name);
            if (!owner.Methods.TryGetValue(member.Name, out List<Method>? overloads))
                owner.Methods.Add(member.Name, overloads = []);
            if (overloads.Any(existing => existing.Parameters.Select(parameter => parameter.Type)
                .SequenceEqual(member.Parameters.Select(parameter => parameter.Type))))
                throw Error("DUPLICATE", $"method {owner.Name}.{member.Name} with the same parameter types");
            if (overloads.Any(existing => existing.Parameters.Count == member.Parameters.Count))
                throw Error("OVERLOAD", "same-arity overloads require type-directed resolution");
            overloads.Add(member);
        }

        private readonly HashSet<Method> parksForOutput = [];
        private HashSet<Method>? recursive;

        // Discover ordinary-call runtime parking transitively before emitting
        // method signatures. Direct module calls are resolved to their source
        // unit; instance calls conservatively include matching member
        // declarations until the normal typed call resolver selects one.
        private void DiscoverOutputParking()
        {
            if (!UsesSourceRuntime) return;
            Method[] functionsAndMethods = functions.Values
                .Concat(classes.Values.SelectMany(owner => owner.Methods.Values.SelectMany(overloads => overloads)))
                .Concat(classes.Values.SelectMany(owner => owner.Constructors))
                .Concat(httpActors.Values.SelectMany(actor => actor.Helpers.Values.Append(actor.Receive)
                    .Concat(actor.OnStart is { } hook ? [hook] : Array.Empty<Method>())))
                .Concat(MailActorMethods())
                .Where(declaration => !declaration.SignatureOnly).ToArray();
            IEnumerable<Method> ResolveCandidates(Method declaration, int at) =>
                at > declaration.BodyStart && sourceByIdentity[declaration.Unit].Tokens[at - 1].Text == "."
                    ? Members(declaration, at).Concat(ExtensionsNamed(declaration.Unit, sourceByIdentity[declaration.Unit].Tokens[at].Text))
                    : Members(declaration, at);
            IEnumerable<Method> Members(Method declaration, int at)
            {
                SourceScope scope = sourceByIdentity[declaration.Unit];
                string symbol = scope.Tokens[at].Text;
                if (at > declaration.BodyStart && scope.Tokens[at - 1].Text == ".")
                {
                    string receiver = at >= 2 ? scope.Tokens[at - 2].Text : "";
                    if (scope.Imports.TryGetValue(receiver, out var imported) && imported.Import.Qualifies)
                    {
                        SourceScope target = sourceByIdentity[imported.TargetIdentity];
                        if (functions.TryGetValue(target.Canonical(symbol), out Method? importedFunction) ||
                            functions.TryGetValue(target.Canonical(ExtensionPrefix + symbol), out importedFunction))
                            return [importedFunction];
                        return [];
                    }
                    if (declaration.Owner is { } ownerName && classes.TryGetValue(ownerName, out Class? owner))
                    {
                        if (receiver == "self")
                            return owner.Methods.TryGetValue(symbol, out List<Method>? own) ? own : [];
                        if (at >= 4 && scope.Tokens[at - 3].Text == "." && scope.Tokens[at - 4].Text == "self" &&
                            owner.Fields.Find(field => field.Name == receiver) is { } field)
                            return classes.TryGetValue(field.Type.Name, out Class? fieldOwner) &&
                                fieldOwner.Methods.TryGetValue(symbol, out List<Method>? members) ? members : [];
                    }
                    if (declaration.Parameters.FirstOrDefault(parameter => parameter.Name == receiver) is { } formal)
                        return classes.TryGetValue(formal.Type.Name, out Class? formalOwner) &&
                            formalOwner.Methods.TryGetValue(symbol, out List<Method>? members) ? members : [];
                    return functionsAndMethods.Where(candidate => candidate.Owner is not null &&
                            candidate.Name == symbol && (candidate.Unit == declaration.Unit ||
                                scope.Imports.Values.Any(imported => imported.TargetIdentity == candidate.Unit)))
                        .Concat(declaration.ActorKey is { } key && ActorHelpers(key).TryGetValue(symbol, out Method? helper)
                            ? [helper] : Array.Empty<Method>());
                }
                if (functions.TryGetValue(scope.Canonical(symbol), out Method? local)) return [local];
                if (declaration.ActorKey is { } mailKey && mailActorKeys.Contains(mailKey) &&
                    ActorHelpers(mailKey).TryGetValue(symbol, out Method? mailHelper)) return [mailHelper];
                if (scope.Imports.TryGetValue(symbol, out var importedFunctionBinding) &&
                    importedFunctionBinding.Import.Kind == "fnc")
                {
                    SourceScope target = sourceByIdentity[importedFunctionBinding.TargetIdentity];
                    if (functions.TryGetValue(target.Canonical(importedFunctionBinding.Import.ExportedName ??
                        importedFunctionBinding.Import.Name), out Method? importedFunction)) return [importedFunction];
                }
                return [];
            }

            bool changed;
            do
            {
                changed = false;
                foreach (Method declaration in functionsAndMethods)
                {
                    if (parksForOutput.Contains(declaration)) continue;
                    SourceScope scope = sourceByIdentity[declaration.Unit];
                    for (int at = declaration.BodyStart; at < declaration.BodyEnd - 1; at++)
                    {
                        bool directOutput = scope.Tokens[at].Text == "stdio" &&
                            !scope.Imports.ContainsKey("stdio") && scope.Tokens[at + 1].Text == "." &&
                            scope.Tokens[at + 2].Text is "println" or "log" or "out" or "err" or "meta";
                        bool targetParks = scope.Tokens[at + 1].Text == "(" &&
                            ResolveCandidates(declaration, at).Any(parksForOutput.Contains);
                        if (!directOutput && !targetParks) continue;
                        changed |= parksForOutput.Add(declaration);
                        break;
                    }
                }
            } while (changed);
            foreach (HttpActor actor in httpActors.Values)
            {
                if (actor.OnStart is { } hook && parksForOutput.Contains(hook))
                    throw Error("EFFECT", "on_start output parking requires a lifecycle continuation");
                if (!parksForOutput.Contains(actor.Receive) && !actor.Helpers.Values.Any(parksForOutput.Contains))
                    continue;
                if (actor.Unary) throw Error("EFFECT", "typed unary output requires a unary continuation");
                actor.GeneralAsync = true;
            }
            if (parksForOutput.Any(declaration => declaration.Constructor))
                throw Error("EFFECT", "constructor output requires initialization continuation authority");
        }

        // A callable that can reach itself checks the CLR stack before each
        // frame, so endless recursion fails its actor and not the process.
        // Any mention of a callable's name counts as a call.
        private bool MayRecurse(Method declaration)
        {
            if (declaration.TypeArguments is not null) return true;
            declaration = declaration.Original ?? declaration;
            if (recursive is null)
            {
                Method[] all = functions.Values
                    .Concat(classes.Values.SelectMany(owner => owner.Methods.Values.SelectMany(overloads => overloads)))
                    .Concat(classes.Values.SelectMany(owner => owner.Constructors))
                    .Concat(httpActors.Values.SelectMany(actor => actor.Helpers.Values)).Concat(MailActorMethods())
                    .Where(candidate => !candidate.SignatureOnly).Distinct().ToArray();
                ILookup<string, Method> named = all.Select(candidate => (Name: Written(PlainName(candidate.Constructor ? candidate.Owner! : candidate.Name)), candidate))
                    .Concat(httpActors.Values.SelectMany(actor => actor.Helpers).Concat(localActors.Values.SelectMany(actor => actor.Helpers))
                        .Where(helper => all.Contains(helper.Value)).Select(helper => (Name: helper.Key, candidate: helper.Value)))
                    .ToLookup(entry => entry.Name, entry => entry.candidate);
                var calls = all.ToDictionary(candidate => candidate, candidate =>
                    sourceByIdentity[candidate.Unit].Tokens.Skip(candidate.BodyStart)
                        .Take(candidate.BodyEnd - candidate.BodyStart).Select(token => token.Text)
                        .Distinct().SelectMany(name => named[name]).ToArray());
                recursive = [];
                foreach (Method start in all)
                {
                    var seen = new HashSet<Method>();
                    var pending = new Stack<Method>(calls[start]);
                    while (pending.TryPop(out Method? next) && !seen.Contains(start))
                        if (seen.Add(next)) foreach (Method callee in calls[next]) pending.Push(callee);
                    if (seen.Contains(start)) recursive.Add(start);
                }
            }
            return recursive.Contains(declaration);
        }

        // Undoes SourceScope.Canonical.
        private static string PlainName(string canonical)
        {
            int digits = 1;
            while (canonical[0] == 'u' && digits < canonical.Length && char.IsAsciiDigit(canonical[digits])) digits++;
            return digits > 1 && digits < canonical.Length && canonical[digits] == '_' ? canonical[(digits + 1)..] : canonical;
        }

        private IReadOnlyDictionary<string, Method> ActorHelpers(string key) =>
            localActors.TryGetValue(key, out LocalActor? local) ? local.Helpers : httpActors[key].Helpers;

        private string ContextMailCode() => InMailActor ? "null" : method!.ActorKey is not null
            ? CurrentActorMail().Code : parksForOutput.Contains(method) ? "__source_mail" : "null";

        private void ReadDeclarations(bool allowLibrary)
        {
            DiscoverAliases();
            DiscoverTemplates();
            // An enum can hold references to actors.
            DiscoverMailActors();
            DiscoverEnums();
            DiscoverTargets();
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                if (Current.Text is "namespace" or "use")
                    SkipHeaderDeclaration();
                int importCount = 0;
                while (Current.Text == "import")
                {
                    importCount += SkipImport();
                }
                if (importCount != scope.Unit.Imports.Count)
                    throw Error("IMPORT", "source header does not match resolved import graph");

                bool module = false;
                if (Current.Text == "define")
                {
                    int start = index;
                    index++;
                    bool publicModule = Take("pub");
                    if (Take("module"))
                    {
                        module = true;
                        scope.ModuleName = ModuleName();
                        scope.PublicModule = publicModule;
                        Expect("as");
                    }
                    else index = start;
                }
                while (Current.Text.Length != 0 && (!module || Current.Text != "end"))
                {
                    bool isPublic = Take("pub");
                    if (AtAlias(index, "=")) SkipAlias();
                    else if (AtExtension()) ReadExtension(isPublic);
                    else if (!isPublic && Take("impl")) SkipImplementation();
                    else if (Take("declare")) ReadForwardActor();
                    else if (Current.Text is "mtd" || Current.Text is "susp" or "suspends" && tokens[index + 1].Text == "mtd")
                    {
                        bool suspendsMethod = Take("susp") || Take("suspends");
                        Expect("mtd");
                        ReadAttachedMethod(suspendsMethod, isPublic);
                    }
                    else if (Take("define"))
                    {
                        if (!isPublic) isPublic = Take("pub");
                        if (AtEnumDeclaration(index)) { SkipEnumDeclaration(); continue; }
                        if (AtAlias(index, "as")) { SkipAlias(); continue; }
                        if (Current.Text is "actor" or "isolated" or "shared" or "serial" or "unary" or "durable" or "persistent")
                        {
                            if (IsMailActorDeclaration(index, out _)) ReadMailActor(isPublic);
                            else if (AtStoredActor()) throw Error("ACTOR", "a durable actor needs a receive of ActorMail<int>, ActorMail<bool> or ActorMail<String>, and no HTTP");
                            else if (IsLocalActorDeclaration()) ReadLocalActor(isPublic);
                            else ReadHttpActor();
                        }
                        else if (Current.Text == "untrusted" && tokens[index + 1].Text == "actor")
                            throw Error("ACTOR", "an untrusted actor runs only inside a tenant VM");
                        else if (Current.Text == "state" && tokens[index + 1].Text == "on") { index++; ReadAttachedActorState(); }
                        else if (Take("interface")) ReadInterface(isPublic);
                        else if (Take("inverted")) ReadInverted(isPublic);
                        else if (Current.Text == "struct") ReadStruct(isPublic);
                        else ReadClass(isPublic);
                    }
                    else
                    {
                        bool suspend = Take("susp") || Take("suspends") || Take("async");
                        bool routine = Take("routine");
                        if (!routine) Expect("fnc");
                        if (IsTemplate(scope.Canonical(Current.Text), TemplateKind.Function)) { SkipCallable(); continue; }
                        Method declaration = ReadMethod(null, isPublic, routine, suspend: suspend);
                        if (!functions.TryAdd(scope.Canonical(declaration.Name), declaration))
                            throw Error("DUPLICATE", "function " + declaration.Name);
                    }
                }
                if (module) Expect("end");
                if (Current.Text.Length != 0)
                    throw Error("SYNTAX", "trailing source after module");
            }
            ReadImplementations();
            foreach (var (scope, at, suspend, isPublic) in earlyMethods)
            {
                SwitchScope(scope, at);
                ReadAttachedMethod(suspend, isPublic, last: true);
            }
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                foreach (ResolvedSourceImport resolved in scope.Unit.Imports)
                {
                    SourceImport import = resolved.Import;
                    SourceScope target = sourceByIdentity[resolved.TargetIdentity];
                    string exported = import.ExportedName ?? import.Name;
                    if (import.Kind == "module")
                    {
                        if (!OresSourceModuleCompiler.IsLibraryFileWithoutModule(resolved.TargetIdentity, target.ModuleName) &&
                            (target.ModuleName != exported || import.Package && !target.PublicModule))
                            throw Error("IMPORT", "import does not select the declared public module " + exported);
                    }
                    else if (import.Kind == "namespace")
                    {
                        if (target.ModuleName is { } inner)
                            throw Error("IMPORT", $"{import.Specifier} declares module {inner}; write `import module {inner}`");
                    }
                    else if (import.Kind == "fnc")
                    {
                        if (!functions.TryGetValue(target.Canonical(exported), out Method? function) || !function.Public)
                            throw Error("VISIBILITY", $"{ImportRefusal(target, exported, "fnc")}: import does not select a public function {exported}");
                    }
                    else if (import.Kind == "extension") continue;
                    else if (!import.SelectsType)
                        throw Error("IMPORT", "unsupported nominal import selector " + import.Kind);
                    else if (!HasPublicType(import.Kind, target.Canonical(exported)))
                        throw Error("VISIBILITY", $"{ImportRefusal(target, exported, import.Kind)}: import does not select a public {import.Kind} {exported}");
                }
            }
            foreach (var (name, template) in templates)
                if (template.Kind != TemplateKind.Function && (classes.ContainsKey(name) || enums.ContainsKey(name)))
                    throw Error("DUPLICATE", "type name " + PlainName(name));
            FinishMailActors();
            CheckProtocolActors();
            CheckAliases();
            ActivateExtensions();
            InferReceivers();
            ValidateErrorClasses();
            foreach (Class owner in classes.Values.ToArray()) ValidateClass(owner);
            ValidateNominalFieldDefaults();
            foreach (EnumDeclaration declared in enums.Values.ToArray()) ValidateEnum(declared);
            declarationsRead = true;
            foreach (Method function in functions.Values.ToArray())
            {
                SwitchScope(sourceByIdentity[function.Unit]);
                ValidateSignature(function);
            }
            foreach (HttpActor actor in httpActors.Values)
            {
                SwitchScope(sourceByIdentity[actor.Receive.Unit]);
                ValidateSignature(actor.Receive);
                if (actor.OnStart is { } hook) ValidateSignature(hook);
                foreach (Method helper in actor.Helpers.Values) ValidateSignature(helper);
            }
            foreach (LocalActor actor in localActors.Values.Where(actor => actor.Mail is null))
            {
                SwitchScope(sourceByIdentity[actor.Receive.Unit]);
                if (actor.StageInput is { } input)
                {
                    ValidateActorTransfer(input);
                    ValidateActorTransfer(actor.StageOutput!);
                }
                foreach (var contract in actor.Contracts)
                {
                    ValidateActorTransfer(contract.Key);
                    ValidateActorTransfer(contract.Value);
                }
                ValidateSignature(actor.Receive);
                if (actor.Init is { } init) ValidateSignature(init);
                if (actor.TearDown is { } teardown) ValidateSignature(teardown);
                foreach (Method helper in actor.Helpers.Values) ValidateSignature(helper);
            }
            SwitchScope(entryScope);
            if (!functions.TryGetValue(entryScope.Canonical("main"), out Method? main))
            {
                if (!allowLibrary) throw Error("ENTRY", "expected main(): int or void");
            }
            else if (main.Result != Int && main.Result != Void && !(mailActorKeys.Count != 0 && main.Result.Result &&
                (main.Result.Argument == Int || main.Result.Argument!.Void)) || main.Parameters.Count != 0)
                throw Error("ENTRY", "expected main(): int or void");
        }

        // `import extension f, g as h from "./x.atto"` counts as two.
        private int SkipImport()
        {
            int start = index;
            SkipHeaderDeclaration();
            return 1 + tokens.Skip(start).Take(index - start).Count(token => token.Text == ",");
        }

        private void SkipHeaderDeclaration()
        {
            while (!Take(";"))
            {
                if (Current.Text.Length == 0)
                    throw Error("IMPORT", "unterminated source header");
                index++;
            }
        }

        private void ValidateClass(Class owner)
        {
            var outer = typeArguments;
            typeArguments = owner.TypeArguments;
            ValidateClassMembers(owner);
            typeArguments = outer;
        }

        private void ValidateClassMembers(Class owner)
        {
            SwitchScope(sourceByIdentity[owner.Unit]);
            if (owner.Interface)
            {
                ValidateInterface(owner);
                foreach (Method member in owner.Methods.Values.SelectMany(overloads => overloads)) ValidateSignature(member);
                return;
            }
            RefuseHandleFields(owner.Name, owner.Fields);
            if (IsInverted(owner.Name)) RequireColumns(owner);
            foreach (Field field in owner.Fields)
                ValidateType(field.Type);
            foreach (Method member in owner.Methods.Values.SelectMany(overloads => overloads))
                ValidateSignature(member);
            foreach (Method constructor in owner.Constructors)
                ValidateSignature(constructor);
            foreach (NominalType implemented in owner.Interfaces)
            {
                ValidateType(implemented);
                if (implemented.Name == "UnaryRequest") continue;
                if (!classes.TryGetValue(implemented.Name, out Class? contract) || !contract.Interface)
                    throw Error("TYPE", "implements requires nominal interface");
                foreach (Method required in ContractsOf(contract).Append(contract).SelectMany(known => known.Methods.Values).SelectMany(overloads => overloads))
                {
                    if (!owner.Methods.TryGetValue(required.Name, out List<Method>? candidates) ||
                        !candidates.Any(candidate => candidate.Public && !candidate.Static && candidate.FieldLoan is null &&
                            Conforms(candidate, required)))
                        throw Error("TYPE", KeptButLent(candidates, required) is { } kept
                            ? $"{owner.Name}.{required.Name} keeps parameter {kept}, but the interface lets a caller lend it; declare it rebind in the interface"
                            : "missing conforming interface method " + required.Name);
                }
            }
        }

        private void ValidateSignature(Method declaration)
        {
            var outer = typeArguments;
            typeArguments = declaration.TypeArguments ?? outer;
            if (declaration.Result != LifetimeTypeParameter) ValidateType(declaration.Result, allowVoid: true);
            foreach (Parameter parameter in declaration.Parameters)
                if (parameter.Type != LifetimeTypeParameter) ValidateType(parameter.Type);
            ValidateLifetimeSelector(declaration);
            ValidateReturnedFieldLoan(declaration);
            typeArguments = outer;
        }

        private bool Frozen(Class owner) =>
            owner.Fields.All(field => !field.Rebind && !field.Writable && (field.Type.Scalar || field.Type.Shared)) &&
            owner.Methods.Values.SelectMany(overloads => overloads).All(method => !method.MutableReceiver);

        private void Line(int indentation, string text) =>
            output.Append(' ', indentation * 4).AppendLine(text);

        private bool HasCooperationCheckpoint(Method declaration)
        {
            List<Token> bodyTokens = sourceByIdentity[declaration.Unit].Tokens;
            for (int at = declaration.BodyStart; at + 1 <= declaration.BodyEnd; at++)
                if (bodyTokens[at].Text == "rt" && bodyTokens[at + 1].Text == "cooperate")
                    return true;
            return false;
        }

        internal string Emit(bool allowLibrary = false)
        {
            InferKeptParameters(allowLibrary);
            Prepare(allowLibrary);
            EmitProgram();
            // The same text on every host: AppendLine and raw strings follow Windows line endings.
            return WithCodeDigests(output.Replace("\r\n", "\n").ToString());
        }

        // Everything that has to be known before a body is read.
        private void Prepare(bool allowLibrary)
        {
            ReadDeclarations(allowLibrary);
            usesNetwork |= sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text is "network" or "NioListener" or "NioConnection" or "NioReader" or "NioWriter"));
            usesBytes |= sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text == "Bytes"));
            usesProcessIo |= usesNetwork;
            usesOutboundHttp |= sourceScopes.Any(scope => scope.Imports.Values.Any(imported => imported.TargetIdentity == HttpClientModule));
            usesProcessIo |= usesOutboundHttp;
            usesTasks |= functions.GetValueOrDefault(entryScope.Canonical("main")) is { Suspend: true };
            usesTasks |= sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text is "task" or "nb" or "nb!") || AtFutureFunction(scope.Tokens));
            usesProcessIo |= functions.Values.Concat(classes.Values.SelectMany(owner =>
                owner.Methods.Values.SelectMany(overloads => overloads))).Any(declaration =>
                declaration.Suspend && !declaration.SignatureOnly && HasCooperationCheckpoint(declaration));
            usesProcessIo |= sourceScopes.Any(scope => !functions.ContainsKey(scope.Canonical("sleep")) &&
                Enumerable.Range(1, Math.Max(0, scope.Tokens.Count - 2)).Any(at => scope.Tokens[at].Text == "sleep" &&
                    scope.Tokens[at - 1].Text != "." && scope.Tokens[at + 1].Text == "("));
            usesProcessIo |= sourceScopes.Any(scope => Enumerable.Range(0, Math.Max(0, scope.Tokens.Count - 2)).Any(at =>
                scope.Tokens[at].Text == "thread" && scope.Tokens[at + 1].Text == "." && scope.Tokens[at + 2].Text is "create" or "spawn"));
            usesProcessIo |= sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text is "readch" or "writech" or "Channel" or "sleep_async") ||
                Enumerable.Range(0, Math.Max(0, scope.Tokens.Count - 2)).Any(at => scope.Tokens[at].Text == "stdio" &&
                    scope.Tokens[at + 1].Text == "." && scope.Tokens[at + 2].Text is "in" or "out" or "err" or "meta") ||
                scope.Imports.Values.Any(imported => IsProcessModule(imported.TargetIdentity) || IsStreamModule(imported.TargetIdentity)));
            DiscoverOutputParking();
        }

        private void EmitProgram()
        {
            Line(0, "// Generated from checked Atto nominal ownership and types.");
            if (UsesDouble) Line(0, "#pragma warning disable CS0162, CS1718 // `x != x` finds NaN, and constants decide some branches.");
            Line(0, "#nullable enable");
            Line(0, "using System;");
            Line(0, "using System.Text;");
            Line(0, "using System.Collections.Generic;");
            Line(0, "using System.Threading.Tasks;");
            if (UsesSourceRuntime || usesBytes)
            {
                Line(0, "using Ores.Net.Runtime;");
                Line(0, "using Ores.Net.Runtime.Http;");
            }
            Line(0, "namespace Oreslang.Generated;");
            EmitCoreTypes();
            if (usesProcessIo) EmitChannelCoreTypes();
            if (usesOutboundHttp) EmitHttpClientCoreTypes();
            if (usesBytes) EmitBytesCoreTypes();
            if (usesNetwork) EmitTcpTaskCoreTypes();
            Line(0, "internal sealed class SharedIdentity<T> where T : class");
            Line(0, "{");
            Line(1, "private readonly T payload;");
            Line(1, "internal SharedIdentity(T payload) => this.payload = payload;");
            Line(0, "}");
            Line(0, "internal static class OwnedMove");
            Line(0, "{");
            Line(1, "internal static T Replace<T>(ref T source, T next) { T value = source; source = next; return value; }");
            Line(1, "internal static T Take<T>(ref T source) where T : class");
            Line(1, "{");
            Line(2, "T value = source;");
            Line(2, "source = null!;");
            Line(2, "return value;");
            Line(1, "}");
            Line(0, "}");
            var emitted = new HashSet<string>(StringComparer.Ordinal);
            // A body can name a generic interface with new arguments, which adds a class here.
            void EmitClasses()
            {
                for (int at = 0; at < stores.Count; at++) RowType(new NominalType(stores[at]));
                while (classes.Values.FirstOrDefault(owner => !emitted.Contains(owner.Name)) is { } next)
                {
                    emitted.Add(next.Name);
                    if (next.RowOf is not null) { EmitRow(next); continue; }
                    if (next.Interface) ValidateInterface(next);
                    EmitClass(next);
                }
            }
            EmitErrorClasses();
            EmitClasses();
            Line(0, $"internal static {(GenericFunctions || UsesColumns ? "partial " : "")}class NominalProgram");
            Line(0, "{");
            if (functions.TryGetValue(entryScope.Canonical("main"), out Method? entry))
            {
                string entryCall = FunctionIdentifier(entryScope.Canonical("main")) + "()";
                if (entry.Result.Result) EmitResultMain(entry);
                else if (entry.Suspend || parksForOutput.Contains(entry))
                {
                    if (!UsesSourceRuntime)
                        throw Error("ENTRY", "suspended nominal root requires an admitted source runtime");
                    string invocation = CallableCode(entry) + (parksForOutput.Contains(entry) ? "(null)" : "()");
                    if (usesProcessIo)
                    {
                        string processEntry = entry.Result.Void
                            ? $"async () => {{ await {invocation}; return 0L; }}" : $"() => {invocation}";
                        Line(1, $"public static async Task<long> RunAsync() => await SourceHttpEnvironment.RunProcessAsync({processEntry}{(usesOutboundHttp ? ", outboundHttp: true" : "")}{(usesNetwork ? ", tcpNetwork: true" : "")});");
                    }
                    else if (usesLocalActors)
                    {
                        string actorEntry = entry.Result.Void
                            ? $"async () => {{ await {invocation}; return 0L; }}" : $"() => {invocation}";
                        Line(1, $"public static async Task<long> RunAsync() => await SourceHttpEnvironment.RunActorProgramAsync({actorEntry});");
                    }
                    else if (entry.Result.Void)
                        Line(1, $"public static async Task<long> RunAsync() {{ await SourceHttpEnvironment.RunAsync(() => {invocation}); return 0L; }}");
                    else
                        Line(1, $"public static async Task<long> RunAsync() {{ long result = 0; await SourceHttpEnvironment.RunAsync(async () => {{ result = await {invocation}; }}); return result; }}");
                }
                else if (usesProcessIo)
                {
                    // An immediate hosted operation may appear in a non-
                    // suspending root. It still needs root-owned capabilities.
                    string processEntry = entry.Result.Void
                        ? $"() => {{ {entryCall}; return Task.FromResult(0L); }}" : $"() => Task.FromResult({entryCall})";
                    Line(1, $"public static async Task<long> RunAsync() => await SourceHttpEnvironment.RunProcessAsync({processEntry}{(usesOutboundHttp ? ", outboundHttp: true" : "")}{(usesNetwork ? ", tcpNetwork: true" : "")});");
                }
                else if (mailActorKeys.Count != 0)
                    Line(1, $"public static async Task<long> RunAsync() => await SourceHttpEnvironment.RunActorProgramAsync(() => {(entry.Result.Void ? $"{{ {entryCall}; return Task.FromResult(0L); }}" : $"Task.FromResult({entryCall})")});");
                else if (entry.Result == Void)
                    Line(1, $"public static long Run() {{ {entryCall}; return 0L; }}");
                else Line(1, $"public static long Run() => {entryCall};");
            }
            var emittedFunctions = new HashSet<string>(StringComparer.Ordinal);
            foreach (Method function in functions.Values.ToArray())
            {
                emittedFunctions.Add(CallableCode(function));
                EmitMethod(function);
            }
            foreach (HttpActor actor in httpActors.Values)
            {
                if (actor.OnStart is { } hook) EmitMethod(hook);
                foreach (Method helper in actor.Helpers.Values) EmitMethod(helper);
                EmitMethod(actor.Receive);
            }
            foreach (LocalActor actor in localActors.Values)
            {
                if (actor.Init is { } init) EmitMethod(init);
                if (actor.Start is { } started) EmitMethod(started);
                if (actor.TearDown is { } teardown) EmitMethod(teardown);
                foreach (Method helper in actor.Helpers.Values) EmitMethod(helper);
                EmitMethod(actor.Receive);
                if (actor.Mail is not null) EmitMailSpawner(actor);
                else EmitLocalActorSpawner(actor);
            }
            if (usesHttp) EmitActorBindings();
            Line(0, "}");
            EmitMailVersions();
            EmitInstances(emittedFunctions, EmitClasses);
            EmitFixedTuples();
            EmitProducts();
            EmitSavedFrames();
            EmitInterfaceCells();
        }

        private readonly HashSet<int> fixedTupleArities = [];

        // Fixed homogeneous Copy products have statically shaped value
        // storage. A dynamic projection evaluates its signed index once and
        // traps on a miss; it never treats the product as a heap Array.
        private void EmitFixedTuples()
        {
            foreach (int arity in fixedTupleArities.Order())
            {
                string name = $"GuestTuple{arity}";
                Line(0, $"internal readonly struct {name}<T>");
                Line(0, "{");
                for (int i = 0; i < arity; i++)
                    Line(1, $"private readonly T slot{i};");
                string parameters = string.Join(", ", Enumerable.Range(0, arity).Select(i => $"T item{i}"));
                Line(1, $"internal {name}({parameters})");
                Line(1, "{");
                for (int i = 0; i < arity; i++)
                    Line(2, $"slot{i} = item{i};");
                Line(1, "}");
                Line(1, "internal T Get(long index) => index switch");
                Line(1, "{");
                for (int i = 0; i < arity; i++)
                    Line(2, $"{i}L => slot{i},");
                Line(2, "_ => throw new IndexOutOfRangeException(\"tuple index out of bounds\")");
                Line(1, "};");
                if (SavesActorFrames)
                {
                    Line(1, "internal void Write(StringBuilder cells, Action<StringBuilder, T> write)");
                    Line(1, "{");
                    for (int i = 0; i < arity; i++) Line(2, $"write(cells, slot{i});");
                    Line(1, "}");
                    Line(1, $"internal static {name}<T> Read(ref ReadOnlySpan<char> cells, GuestCellReader<T> read) =>");
                    Line(2, $"new({string.Join(", ", Enumerable.Repeat("read(ref cells)", arity))});");
                }
                Line(0, "}");
            }
        }

        private void EmitCoreTypes()
        {
            output.AppendLine("""
                internal static class GuestShift
                {
                    internal static int Count(long value) => value is >= 0 and <= 63
                        ? (int)value : throw new ArgumentOutOfRangeException(nameof(value));
                }

                """);
            // An array that actor state may own says so before it changes.
            string writing = stateArrays ? " { Writing();" : " =>", growing = stateArrays ? " { Growing(items.Count);" : " =>", end = stateArrays ? " }" : "";
            output.AppendLine($$"""
                internal sealed partial class GuestArray<T>
                {
                    private readonly List<T> items = new();
                    internal long Size => items.Count;
                    internal T Get(long index) => items[checked((int)index)];
                    internal GuestOption<T> GetCopy(long index) => index >= 0 && index < items.Count
                        ? GuestOption<T>.Some(items[(int)index]) : GuestOption<T>.None();
                    internal void Add(T value){{growing}} items.Add(value);{{end}}
                    internal void Set(long index, T value){{writing}} items[checked((int)index)] = value;{{end}}
                    internal GuestOption<T> Pop()
                    {
                        if (items.Count == 0) return GuestOption<T>.None();
                        {{(stateArrays ? "Writing();\n            " : "")}}int last = items.Count - 1;
                        T value = items[last];
                        items.RemoveAt(last);
                        return GuestOption<T>.Some(value);
                    }
                    internal IEnumerable<T> Entries => items;
                    internal static GuestArray<T> Of(params T[] values)
                    {
                        var result = new GuestArray<T>();
                        foreach (T value in values) result.Add(value);
                        return result;
                    }
                }

                """);
            if (stateArrays) EmitStateArrayClass();
            output.AppendLine("""
                internal sealed partial class GuestOption<T>
                {
                    private bool present;
                    private T value;
                    private GuestOption(bool present, T value)
                    {
                        this.present = present;
                        this.value = value;
                    }
                    internal static GuestOption<T> Some(T value) => new(true, value);
                    internal static GuestOption<T> None() => new(false, default!);
                    internal bool IsNone() => !present;
                    internal bool IsSome() => present;
                    internal bool SomeIs(T other) => present && Ores.Net.Runtime.AttoDouble.Same(value, other);
                    /// <summary>The value, left in place; only copyable values are read this way.</summary>
                    internal GuestOption<T> Copy() => new(present, value);
                    internal T Peek() => present ? value : throw new InvalidOperationException("None");
                    internal T UnwrapOr(T fallback) => present ? value : fallback;
                    internal T Unwrap()
                    {
                        if (!present) throw new InvalidOperationException("None");
                        T result = value;
                        value = default!;
                        present = false;
                        return result;
                    }
                }

                internal readonly struct GuestUnit { }

                internal sealed partial class GuestResult<T, E>
                {
                    private int tag;
                    private T value;
                    private E error;
                    private GuestResult(int tag, T value, E error)
                    {
                        this.tag = tag;
                        this.value = value;
                        this.error = error;
                    }
                    internal static GuestResult<T, E> Ok(T value) => new(1, value, default!);
                    internal static GuestResult<T, E> Err(E error) => new(2, default!, error);
                    internal bool IsErr() => tag == 2;
                    internal bool IsOk() => tag == 1;
                    internal bool OkIs(T other) => tag == 1 && Ores.Net.Runtime.AttoDouble.Same(value, other);
                    internal bool ErrIs(Func<E, bool> test) => tag == 2 && test(error);
                    internal GuestResult<T, E> Copy() => new(tag, value, error);
                    internal T Peek() => tag == 1 ? value : throw new InvalidOperationException("Err or consumed Result");
                    internal E PeekErr() => tag == 2 ? error : throw new InvalidOperationException("Ok or consumed Result");
                    internal T Unwrap()
                    {
                        if (tag != 1) throw new InvalidOperationException("Err or consumed Result");
                        T result = value;
                        value = default!;
                        tag = 0;
                        return result;
                    }
                    internal E UnwrapErr()
                    {
                        if (tag != 2) throw new InvalidOperationException("Ok or consumed Result");
                        E result = error;
                        error = default!;
                        tag = 0;
                        return result;
                    }
                }

                internal static class GuestText
                {
                    internal static GuestArray<long> Codepoints(string value)
                    {
                        var result = new GuestArray<long>();
                        ReadOnlySpan<char> remaining = value.AsSpan();
                        while (!remaining.IsEmpty)
                        {
                            if (Rune.DecodeFromUtf16(remaining, out Rune scalar, out int used) != System.Buffers.OperationStatus.Done)
                                throw new ArgumentException("String contains an invalid Unicode scalar");
                            result.Add(scalar.Value);
                            remaining = remaining[used..];
                        }
                        return result;
                    }
                    internal static long Length(string value)
                    {
                        long count = 0;
                        foreach (var scalar in value.EnumerateRunes()) count++;
                        return count;
                    }
                    internal static long MonotonicNs() =>
                        checked((long)((Int128)System.Diagnostics.Stopwatch.GetTimestamp() * 1_000_000_000 /
                            System.Diagnostics.Stopwatch.Frequency));
                    internal static void Print(bool value) => Console.WriteLine(value ? "true" : "false");
                    internal static void Print(long value) => Console.WriteLine(value.ToString(System.Globalization.CultureInfo.InvariantCulture));
                    internal static void Print(string value) => Console.WriteLine(value);
                    internal static void PrintPart(string value) => Console.Write(value);
                    internal static GuestArray<string> SplitLiteral(string value, string separator) => separator.Length == 0
                        ? throw new ArgumentException("split_literal delimiter cannot be empty")
                        : GuestArray<string>.Of(value.Split(separator, StringSplitOptions.None));
                    internal static string Format(long value) => value.ToString(System.Globalization.CultureInfo.InvariantCulture);
                    internal static string Format(bool value) => value ? "true" : "false";
                }

                """);
            if (sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text == "from_codepoints")))
                output.AppendLine("""
                    internal static class GuestUnicode
                    {
                        internal static GuestResult<string, Ores.Net.Runtime.GuestError> FromCodepoints(GuestArray<long> scalars)
                        {
                            var text = new StringBuilder();
                            foreach (long value in scalars.Entries)
                            {
                                if (value < 0 || value > 0x10ffff || !Rune.IsValid((int)value))
                                    return GuestResult<string, Ores.Net.Runtime.GuestError>.Err(Ores.Net.Runtime.GuestResults.CreateError("Invalid Unicode scalar"));
                                text.Append(new Rune((int)value).ToString());
                            }
                            return GuestResult<string, Ores.Net.Runtime.GuestError>.Ok(text.ToString());
                        }
                    }
                    """);
            if (usesProcessIo)
            {
                EmitProcessCoreTypes();
                EmitStreamCoreTypes();
            }
            if (usesLocalActors || usesTasks) EmitLocalActorCoreTypes();
            if (mailActorKeys.Count != 0) EmitMailActorCoreTypes();
            EmitEnums();
            EmitTargetCoreTypes();
            if (sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text == "trap!"))) EmitTrapCoreTypes();
        }

        private void EmitClass(Class owner)
        {
            if (owner.NativeState) { EmitMailState(owner); return; }
            if (owner.StoredState) { EmitStoredState(owner); return; }
            if (owner.Interface)
            {
                string parents = owner.Interfaces.Count == 0 ? "" : " : " + string.Join(", ", owner.Interfaces.Select(TypeCode));
                Line(0, $"internal interface {TypeIdentifier(owner.Name)}{parents}");
                Line(0, "{");
                foreach (Method member in owner.Methods.Values.SelectMany(overloads => overloads))
                {
                    string arguments = string.Join(", ", member.Parameters.Select(parameter =>
                        $"{TypeCode(parameter.Type)} {BindingIdentifier(parameter.Name)}"));
                    Line(1, $"{TypeCode(member.Result)} {CallableCode(member)}({arguments});");
                }
                Line(0, "}");
                return;
            }
            bool stored = SavesActorFrames && Storable(owner);
            string[] bases = [.. owner.Interfaces.Select(TypeCode), .. stored ? [$"ISourceFrameCells<{TypeIdentifier(owner.Name)}>"] : Array.Empty<string>()];
            string implements = bases.Length == 0 ? "" : " : " + string.Join(", ", bases);
            Line(0, $"internal sealed {(owner.TypeArguments is null && owner.GenericMethods.Count == 0 && !UsesColumns ? "" : "partial ")}class {TypeIdentifier(owner.Name)}{implements}");
            Line(0, "{");
            foreach (Field field in owner.Fields)
            {
                string visibility = MemberAccess(owner, field.Public);
                if (field.Default == "default!")
                {
                    string storage = FieldIdentifier(field.Name);
                    Line(1, $"private {TypeCode(field.Type)} storage_{storage} = default!;");
                    Line(1, $"internal bool IsInitialized_{storage} {{ get; private set; }}");
                    Line(1, $"{visibility} {TypeCode(field.Type)} {storage} {{ get => IsInitialized_{storage} ? storage_{storage} : throw new InvalidOperationException(\"State read before initialization\"); set {{ storage_{storage} = value; IsInitialized_{storage} = true; }} }}");
                    continue;
                }
                string readOnly = field.Rebind || field.Type.Owned ? "" : "readonly ";
                string initial = field.Default is null ? ";" : " = " + field.Default + ";";
                Line(1, $"{visibility} {readOnly}{TypeCode(field.Type)} {FieldIdentifier(field.Name)}{initial}");
            }
            if (owner.Constructors.Count == 0)
            {
                var initialized = owner.Fields.Where(field => field.Default is null).ToArray();
                string arguments = string.Join(", ", initialized.Select(field =>
                    $"{TypeCode(field.Type)} {BindingIdentifier(field.Name)}"));
                Line(1, $"internal {TypeIdentifier(owner.Name)}({arguments})");
                Line(1, "{");
                foreach (Field field in initialized)
                    Line(2, $"this.{FieldIdentifier(field.Name)} = {BindingIdentifier(field.Name)};");
                Line(1, "}");
            }
            else
            {
                foreach (Method constructor in owner.Constructors)
                    EmitMethod(constructor);
            }
            // A body can add instances of a generic method, which are written later.
            foreach (Method member in owner.Methods.Values.SelectMany(overloads => overloads).ToArray())
                if (usedMembers.Contains(member)) continue;
                else if (owner.TypeArguments is null) EmitMethod(member);
                else if (ContractsOf(owner).Any(contract => contract.Methods.ContainsKey(member.Name))) UseMember(member);
            if (stored) EmitClassCells(owner);
            Line(0, "}");
        }

        private void EmitMethod(Method declaration)
        {
            method = declaration;
            typeArguments = declaration.TypeArguments;
            actorTerminalAwait = false;
            actorTimerAwait = false;
            actorClaimUsed = false;
            SwitchScope(sourceByIdentity[declaration.Unit], declaration.BodyStart);
            borrowObserver?.Begin(Written(declaration.Name), Current.Offset, declaration.Owner is null && declaration.ActorKey is null &&
                !declaration.Routine && (declaration.Result.Scalar || declaration.Result.Void || declaration.NamedLifetime is not null) &&
                !declaration.Parameters.Any(parameter => parameter.Mode == ParameterMode.MutBorrow ||
                    declaration.Suspend && parameter.Mode == ParameterMode.Borrow));
            scopes.Clear();
            nextBinding = 0;
            localLoans.Clear();
            returnedReadLastMention = null;
            callLoans.Clear();
            callTemporaries.Clear();
            loops.Clear();
            exceptionalFlows.Clear();
            tryScopes.Clear();
            loopBreakFloor = 0;
            nonRetiringFlowDepth = 0;
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            selfBinding = declaration.Owner is null || declaration.Static ? null :
                new Binding("self", new NominalType(declaration.Owner), false, false, declaration.MutableReceiver);
            initializedFields.Clear();
            localActorInitialized.Clear();
            SeedMailInitialization(declaration);
            localActorInitConditionalDepth = 0;
            parsingAssignmentTarget = false;
            initializingField = false;
            if (declaration.Constructor)
                foreach (Field field in classes[declaration.Owner!].Fields)
                    if (field.Default is not null) initializedFields.Add(field.Name);
            foreach (Parameter parameter in declaration.Parameters)
                Bind(parameter.Name, parameter.Type, parameter.Mode == ParameterMode.Take, parameter.Rebind && parameter.Type.Copy,
                    parameter.Mode is ParameterMode.Take or ParameterMode.MutBorrow && parameter.Writable && !parameter.Type.Shared,
                    reportParameter: true);
            RequireKeptHandles(declaration);
            bool localActor = declaration.ActorKey is { } key && localActors.ContainsKey(key);
            Binding? hookMail = declaration.ActorHook || declaration.ActorHelper
                ? Bind("_actor_mail", localActor ? LocalActorContextType : HttpMail, false, false) : null;
            string staticPart = declaration.Owner is null || declaration.Static ? "static " : "";
            bool parks = parksForOutput.Contains(declaration);
            if (parks && declaration.Parameters.Any(parameter => parameter.Mode == ParameterMode.MutBorrow))
                throw Error("BORROW", "implicit stdout parking cannot retain an exclusive formal loan");
            bool asyncMethod = localActor && InStageActor && declaration.Suspend || InMailActor && (declaration.Suspend || parks) ||
                declaration.ActorKey is null && (declaration.Suspend || parks) ||
                declaration.ActorKey is not null && !localActor && !declaration.ActorHook &&
                (!declaration.ActorHelper || declaration.Suspend || parks) && httpActors[declaration.ActorKey].GeneralAsync;
            string resultCode = asyncMethod
                ? declaration.Result.Void ? "Task" : $"Task<{TypeCode(declaration.Result)}>"
                : TypeCode(declaration.Result);
            string visibility = declaration.Owner is null || declaration.Constructor ? "internal" : MemberAccess(classes[declaration.Owner], declaration.Public);
            if (declaration.Owner is { } ownerName && !declaration.Static &&
                ContractsOf(classes[ownerName]).Any(contract => contract.Methods.ContainsKey(declaration.Name)))
                visibility = "public";
            string arguments = string.Join(", ", declaration.Parameters.Select(parameter =>
                $"{TypeCode(parameter.Type)} {Lookup(parameter.Name).Code}"));
            Class? actorState = declaration.ActorKey is { } actorKey
                ? localActor ? localActors[actorKey].State : httpActors[actorKey].State : null;
            if (actorState is { } state)
                arguments = TypeIdentifier(state.Name) + " actorState" +
                    (arguments.Length == 0 ? "" : ", " + arguments);
            if (hookMail is not null)
                arguments += (arguments.Length == 0 ? "" : ", ") + $"{(localActor ? "SourceLocalActorContext" : "SourceHttpMail")} {hookMail.Code}";
            if (parks && declaration.ActorKey is null)
                arguments += (arguments.Length == 0 ? "" : ", ") + "SourceHttpMail? __source_mail";
            bool genericLifetime = declaration.NamedLifetime?.TypeParameter is not null;
            string generic = genericLifetime ? "<__LifetimeType>" : "";
            string constraint = genericLifetime ? " where __LifetimeType : class" : "";
            string declarationText = declaration.Constructor
                ? $"{visibility} {TypeIdentifier(declaration.Owner!)}({arguments})"
                : $"{visibility} {staticPart}{(asyncMethod ? "async " : "")}{resultCode} {CallableCode(declaration)}{generic}({arguments}){constraint}";
            int bodyOutput = output.Length;
            savedAwaits.Clear();
            capturedLocals.Clear();
            statementStart = index;
            Line(1, declarationText);
            Line(1, "{");
            if (MayRecurse(declaration))
                Line(2, "System.Runtime.CompilerServices.RuntimeHelpers.EnsureSufficientExecutionStack();");
            int scopeOutput = output.Length;
            startsTasks = false;
            bool returns;
            if (declaration.NamedLifetime is { } selector)
            {
                EmitLifetimeSelector(declaration, selector);
                returns = true;
            }
            else if (declaration.FieldLoan is { } fieldLoan)
            {
                EmitReturnedFieldLoan(declaration, fieldLoan);
                returns = true;
            }
            else if (declaration.ExpressionBody)
            {
                Value result = Expression(expected: declaration.Result);
                result = CheckArgument(result, declaration.Result,
                    declaration.Result.Copy || declaration.Result.Void ? ParameterMode.Value : ParameterMode.ImplicitTake);
                RequireLocalActorInitialization();
                RequireUsed(scopes[^1].Values);
                Line(2, declaration.Result.Void ? result.Code + ";" : $"return {result.Code};");
                borrowObserver?.Return(ActiveLocalLoans, Current.Offset);
                returns = true;
            }
            else returns = Statements(2, "}");
            if (declaration.Constructor) RequireCompleteConstructor();
            if (!returns) RequireLocalActorInitialization();
            if (!returns) RequireWholeSelf();
            if (declaration.ActorKey is not null && !localActor && !declaration.ActorHook && !declaration.ActorHelper &&
                !httpActors[declaration.ActorKey].Unary && !httpActors[declaration.ActorKey].GeneralAsync &&
                !actorTerminalAwait)
                throw Error("ACTOR", "HTTP actor source receive must await its response");
            if (index != declaration.BodyEnd || !returns && !declaration.Result.Void)
                throw Error("RETURN", "callable requires its declared terminal return");
            if (startsTasks && asyncMethod && declaration.Suspend && (declaration.ActorKey is null || InMailActor) && !HandsOutFutures(declaration))
            {
                (string before, string after) = OwnTasks("__task_scope",
                    main: declaration is { Name: "main", Owner: null, ActorKey: null } && declaration.Unit == entryScope.Unit.Identity);
                output.Insert(scopeOutput, before).Append(after);
            }
            Line(1, "}");
            CompleteSavedAwaits(bodyOutput);
            if (!returns) borrowObserver?.Return(ActiveLocalLoans, Current.Offset);
            borrowObserver?.Accept(Current.Offset);
            method = null;
        }

        private Binding Bind(string name, NominalType type, bool owner, bool mutable,
            bool writable = false, Loan? loan = null, bool responseFuture = false,
            int reportOwner = 0, bool reportParameter = false)
        {
            if (currentScope.Imports.ContainsKey(name) || scopes.Any(scope => scope.ContainsKey(name)))
                throw Error("DUPLICATE", "shadowing/duplicate nominal local " + name);
            var binding = new Binding(name, type, owner, mutable, writable, loan, nextBinding++, responseFuture);
            scopes[^1].Add(name, binding);
            if (loan is not null)
            {
                loan.Borrower = binding;
                localLoans.Add(loan);
            }
            if (borrowObserver is { } observer)
            {
                if (!ReportTypeSupported(type)) observer.Unavailable("nominal value type outside the ownership report profile");
                observer.Bind(binding, Current.Offset, reportOwner, reportParameter);
            }
            return binding;
        }

        private bool ReportTypeSupported(NominalType type) => type.Scalar || type == ErrorValue ||
            type.Future && (type.Argument!.Scalar || type.Argument.Void) ||
            classes.TryGetValue(type.Name, out Class? owner) && !owner.Interface && !owner.ActorState &&
                owner.Fields.All(field => field.Type.Scalar) && owner.Methods.Count == 0 && owner.Constructors.Count == 0;

        private void LeaveScope()
        {
            borrowObserver?.LeaveScope(scopes[^1].Values, Current.Offset);
            foreach (Binding binding in scopes[^1].Values)
            {
                if (binding.Loan is not { } loan) continue;
                localLoans.Remove(loan);
            }
            scopes.RemoveAt(scopes.Count - 1);
        }

        private static bool Overlaps(string first, string second) =>
            first == second || first.Length == 0 || second.Length == 0 ||
            second.StartsWith(first + ".", StringComparison.Ordinal) ||
            first.StartsWith(second + ".", StringComparison.Ordinal) ||
            second.StartsWith(first + "[]", StringComparison.Ordinal) ||
            first.StartsWith(second + "[]", StringComparison.Ordinal);

        private bool HasConflictingLoan(Value value, bool mutable) => value.Binding is { } root &&
            callLoans.Concat(ActiveLocalLoans).Any(loan =>
                loan.Root == root && Overlaps(loan.Path, value.Path) && (mutable || loan.Mutable));

        private void RequireCompleteConstructor()
        {
            if (method!.Constructor && classes[method.Owner!].Fields.Any(field => !initializedFields.Contains(field.Name)))
                throw Error("INIT", "constructor must initialize every owning and scalar field before publication");
        }

        private void EnsureReadable(Value value)
        {
            if (value.Binding is { } observed) borrowObserver?.Read(observed, Current.Offset);
            if (value.Type == SelectResultType && value.Binding is { SelectedValueLive: false })
                throw Error("MOVED", "selection result contains a moved value");
            if (value.Binding is { } owner && owner.MovedProjections.Any(path => Overlaps(path, value.Path)))
                throw Error("MOVED", "read overlaps a moved projection");
            if (method!.Constructor && value.Binding == selfBinding && value.Path.Length == 0)
                RequireCompleteConstructor();
            if (HasConflictingLoan(value, mutable: false))
                throw Error("BORROW", "read conflicts with an exclusive active loan");
        }

        private void EnsureWritable(Value value)
        {
            borrowObserver?.Unavailable("write or exclusive loan requires a checked place report");
            if (!value.Writable)
                throw Error("BORROW", "operation requires a writable referent");
            if (HasConflictingLoan(value, mutable: true))
                throw Error("BORROW", "mutation conflicts with an existing loan");
        }

        private Binding Lookup(string name, bool allowReinitialize = false)
        {
            for (int i = scopes.Count - 1; i >= 0; i--)
                if (scopes[i].TryGetValue(name, out Binding? binding))
                {
                    if (taskCaptureScope >= 0 && i < taskCaptureScope)
                    {
                        borrowObserver?.ChildCapture();
                        capturedLocals.Add(binding.Code);
                    }
                    if (binding.TakenByLambda)
                        throw Error("CAPTURE", $"a lambda changes `{name}`, so the variable belongs to that lambda now");
                    if (taskCaptureScope >= 0 && i < taskCaptureScope) RequireUsedHere(binding);
                    bool initializes = allowReinitialize && binding.Mutable && (binding.DeclaredOwner || binding.Type.Copy && !binding.Dropped);
                    if (!initializes) RequireLendersInScope(binding);
                    if (!binding.Live && !initializes)
                    {
                        borrowObserver?.Read(binding, Current.Offset);
                        if (binding.Loan is not null || binding.Held.Count != 0)
                            throw Error("BORROW", "E_BORROW_ACROSS_SUSPENSION: local loan " + name + " expired at a prior await");
                        if (binding.Dropped)
                            throw Error("DROPPED", "scalar " + name + " has already been dropped");
                        throw Error("MOVED", binding.MovedIntoLambda ? $"`{name}` moved into a lambda, which keeps it now" : "owner " + name + " has already moved");
                    }
                    if (taskCaptureScope >= 0 && i < taskCaptureScope)
                    {
                        bool intoLambda = lambdas.Count != 0 && i < lambdas[^1].Scope;
                        if (intoLambda) binding = CaptureInLambda(binding, i);
                        if (i >= taskBodyScope || intoLambda && taskBodyScope < lambdas[^1].Scope) return binding;
                        RequireOneTask(binding.Type);
                        if (binding.Type.Copy && binding.Mutable)
                            throw Error("OWNERSHIP", $"a task cannot use `{name}`, which can change outside it: give the task a `val` copy");
                        if (!binding.Type.Copy) return CaptureMovedTaskOwner(binding, i);
                    }
                    if (inStateGuard && i < stateGuardScope && binding.Type.Owned &&
                        !(InLocalActor && (guardMoveDepth != 0 || guardReadBorrowDepth != 0)) &&
                        !((InStageActor || InMailActor) && binding.Type.Name == "ActorMail" && guardMoveDepth == 0))
                        throw Error("STATE", "state guard cannot capture an external owning or borrowed referent");
                    return binding;
                }
            throw Error("NAME", "unknown binding " + name);
        }

        private readonly record struct BindingLiveness(bool Live, bool SelectedValueLive, string[] MovedProjections,
            IReadOnlyList<Loan> Held, bool MayOwn, bool TakenByLambda, bool Pending)
        {
            internal static BindingLiveness Capture(Binding binding) =>
                new(binding.Live, binding.SelectedValueLive, binding.MovedProjections.ToArray(), binding.Held, binding.MayOwn, binding.TakenByLambda, binding.Pending);

            internal BindingLiveness Join(BindingLiveness other) => new(
                Live && other.Live, SelectedValueLive && other.SelectedValueLive,
                (MovedProjections ?? []).Union(other.MovedProjections ?? [], StringComparer.Ordinal).ToArray(),
                [.. (Held ?? []).Union(other.Held ?? [])], MayOwn || other.MayOwn, TakenByLambda || other.TakenByLambda, Pending || other.Pending);
        }

        private sealed class LoopFlow(string name, Dictionary<Binding, BindingLiveness> entry)
        {
            internal string Name { get; } = name;
            internal Dictionary<Binding, BindingLiveness> Entry { get; } = entry;
            internal Dictionary<Binding, BindingLiveness>? Breaks { get; set; }
        }

        private Dictionary<Binding, BindingLiveness> LiveBindings() =>
            scopes.SelectMany(scope => scope.Values).Concat(selfBinding is null ? [] : [selfBinding]).ToDictionary(binding => binding, BindingLiveness.Capture);

        private static void Restore(Dictionary<Binding, BindingLiveness> state)
        {
            foreach (var (binding, live) in state)
            {
                binding.Live = live.Live; binding.Pending = live.Pending; binding.SelectedValueLive = live.SelectedValueLive;
                binding.TakenByLambda = live.TakenByLambda;
                binding.MovedProjections.Clear();
                binding.MovedProjections.UnionWith(live.MovedProjections ?? []);
                binding.RestoreLoans(live.Held ?? [], live.MayOwn);
            }
        }

        private static void Join(Dictionary<Binding, BindingLiveness> previous, Dictionary<Binding, BindingLiveness> branch) =>
            Restore(previous.ToDictionary(pair => pair.Key, pair => pair.Value.Join(branch.GetValueOrDefault(pair.Key))));

        // The checker retires a loan that ended in only one arm. The exported
        // graph has no matching end on the other arm, so it cannot claim to
        // describe that join.
        private void RequireReportedLoanJoin(Dictionary<Binding, BindingLiveness> left,
            Dictionary<Binding, BindingLiveness> right)
        {
            if (borrowObserver is { } observer && left.Any(pair => pair.Key.Loan is not null &&
                    pair.Value.Live != right.GetValueOrDefault(pair.Key).Live))
                observer.Unavailable("loan ended on only one arm outside the reported ownership profile");
        }

        private static bool RepeatingMove(Binding binding, BindingLiveness before) =>
            before.Live && !binding.Live || before.SelectedValueLive && !binding.SelectedValueLive ||
            binding.MovedProjections.Any(path => !(before.MovedProjections ?? []).Contains(path));

        private void RecordLoopBreak(LoopFlow loop)
        {
            // A terminating branch is removed from the conditional's normal
            // successor. Preserve its actual ownership state for the loop exit.
            var previous = loop.Breaks;
            loop.Breaks = loop.Entry.Keys.ToDictionary(binding => binding, binding =>
                previous is null ? BindingLiveness.Capture(binding) :
                    previous[binding].Join(BindingLiveness.Capture(binding)));
        }

        private void FinishLoop(LoopFlow loop, bool bodyTerminates, bool maySkip)
        {
            if (!bodyTerminates) RequireLoopOwnersPreserved(loop);
            if (maySkip)
            {
                // A while/for can execute zero times; join its entry with every
                // explicit break before admitting a subsequent owner read.
                if (loop.Breaks is { } breaks) Join(loop.Entry, breaks);
                else Restore(loop.Entry);
            }
            else if (loop.Breaks is { } breaks) Restore(breaks);
        }

        // An exception may leave immediately after a move, even where a branch
        // subsequently returns or restores the owner. Keep its conservative
        // state in every enclosing catch's entry snapshot.
        private void RecordExceptionalMove(Binding binding, int movedOwner = 0)
        {
            foreach (var exceptional in exceptionalFlows)
                if (exceptional.TryGetValue(binding, out var previous))
                    exceptional[binding] = previous.Join(BindingLiveness.Capture(binding)) with { Pending = false };
            borrowObserver?.ExceptionalMove(scopes, callLoans, callTemporaries, movedOwner, Current.Offset);
        }

        // A match whose arms are blocks is a statement; one with values is an expression.
        private bool AtMatchStatement()
        {
            if (Current.Text != "match") return false;
            int at = index;
            while (tokens[at].Text is not ("->" or "")) at++;
            return tokens[at].Text == "->" && tokens[at + 1].Text == "{";
        }

        private bool Statements(int indentation, params string[] terminators)
        {
            bool returns = false;
            while (index != statementEnd && !terminators.Contains(Current.Text, StringComparer.Ordinal))
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated statement block");
                if (returns) throw Error("FLOW", "unreachable statement");
                if (++emittedStatements > 32768) throw Error("LIMIT", "statement budget");
                EndUnusedReturnedReadLoans();
                conditionalDepth = 0; hoistedEffects = evaluatedEffects; statementIndentation = indentation; statementStart = index;
                if (method!.ActorKey is not null && actorTerminalAwait && Current.Text is not ("return" or "self"))
                    throw Error("ACTOR", "instructions after a response suspension require a separate logical frame");
                if (method.ActorKey is not null && lambdas.Count == 0 && Current.Text == "self" &&
                    index + 2 < tokens.Count && tokens[index + 1].Text == "." && tokens[index + 2].Text == "end")
                {
                    Expect("self"); Expect("."); Expect("end"); Expect("("); Expect(")"); Expect(";");
                    if (InLocalActor) throw Error("ACTOR", "self.end belongs to HTTP actors");
                    if (httpActors[method.ActorKey].GeneralAsync)
                        Line(indentation, CurrentActorMail().Code + ".End();");
                    else
                    {
                        if (!actorTerminalAwait) throw Error("ACTOR", "HTTP end requires completed response continuation");
                        httpActors[method.ActorKey].EndAfterResponse = true;
                    }
                }
                else if (Take("return"))
                {
                    if (inStateGuard)
                    {
                        if (Take(";"))
                        {
                            RecordGuardResult(Void);
                            Line(indentation, "return;");
                        }
                        else
                        {
                            Value value = Expression();
                            if (!value.Type.Copy && !(InLocalActor && value.Mode == Access.Owned))
                                throw Error("STATE", "actor state guard result cannot retain a loan or reference");
                            RecordGuardResult(value.Type);
                            Expect(";");
                            Line(indentation, $"return {value.Code};");
                        }
                        returns = true;
                        continue;
                    }
                    if (inFinally) throw Error("FINALLY", "E_CLEANUP_CONTROL: a cleanup cannot return: the function may already be returning a value or failing");
                    if (method!.Constructor) RequireCompleteConstructor();
                    RequireLocalActorInitialization();
                    if (method.Result == UnknownType && Current.Text == ";") InferResult(Void);
                    if (method.Result.Void)
                    {
                        RequireWholeSelf();
                        Expect(";");
                        Line(indentation, "return;");
                    }
                    else
                    {
                        Value result = ReturnOperand(method.Result == UnknownType ? null : method.Result);
                        if (method.Result == UnknownType) InferResult(result.Type);
                        RequireWholeSelf();
                        result = CheckArgument(result, method.Result, method.Result.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
                        Expect(";");
                        Line(indentation, $"return {result.Code};");
                    }
                    RequireUsedBeforeReturn();
                    borrowObserver?.Return(ActiveLocalLoans, Current.Offset);
                    returns = true;
                }
                else if (Take("if"))
                {
                    localActorInitConditionalDepth++;
                    try { returns = IfStatement(indentation); }
                    finally { localActorInitConditionalDepth--; }
                }
                else if (AtNegatedIf())
                {
                    index++;
                    localActorInitConditionalDepth++;
                    try { returns = IfStatement(indentation, negated: true); }
                    finally { localActorInitConditionalDepth--; }
                }
                else if (Current.Text == "defer" || SuspendWord(Current.Text) && tokens[index + 1].Text == "defer")
                    returns = DeferStatement(indentation, terminators);
                else if (Current.Text == "task" && tokens[index + 1].Text == "scope")
                    returns = TaskScopeStatement(indentation);
                else if (Take("do"))
                {
                    if (Take("task"))
                    {
                        Value child = ReadSourceTask(discard: true);
                        Take(";");
                        Line(indentation, $"_ = {child.Code};");
                        continue;
                    }
                    if (Current.Text == "if" || AtNegatedIf())
                    {
                        bool negated = Current.Text != "if";
                        index++;
                        localActorInitConditionalDepth++;
                        try { returns = IfStatement(indentation, negated, prefixDo: true); }
                        finally { localActorInitConditionalDepth--; }
                        continue;
                    }
                    Expect("match");
                    borrowObserver?.Unavailable("match ownership requires its typed arm graph");
                    int subject = index + (Current.Text == "<" ? 3 : 0);
                    bool nominalMail = InLocalActor && subject + 3 < tokens.Count &&
                        scopes.Any(scope => scope.TryGetValue(tokens[subject].Text, out Binding? mail) && mail.Type.Name == "ActorMail" &&
                            (!InMailActor || mail.Type.Argument?.Name == "Union")) &&
                        tokens[subject + 1].Text == "." && tokens[subject + 2].Text == "value" &&
                        tokens[subject + 3].Text == "over";
                    returns = nominalMail ? ReadLocalMailMatch(indentation) : ReadChannelWriteMatch(indentation);
                }
                else if (Current.Text is "val" or "let" or "const" && index + 1 < tokens.Count && tokens[index + 1].Text == "(" && AtTupleDestructure())
                    ReadTupleDestructure(indentation);
                else if (Current.Text is "val" or "let" or "const")
                {
                    Local(indentation);
                    if (scopes[^1].Values.MaxBy(local => local.Ordinal) is { Type.Name: "ActorSlot" } slot)
                        Line(indentation, $"using var {slot.Code}_scope = {slot.Code}.Scope();");
                }
                else if (Take("writech"))
                {
                    borrowObserver?.Unavailable("channel transfer graph requires its typed receipt");
                    RequireWaitingCleanup();
                    if (!method.Suspend || method.ActorKey is not null || inStateGuard || HasActiveLocalLoans || HasCallLoans)
                        throw Error("EFFECT", "channel write requires a suspended task without active loans");
                    Value channel = Prefix();
                    if (!channel.Type.Channel) throw Error("TYPE", "writech requires a typed channel");
                    Expect(",");
                    NominalType payload = channel.Type.Argument!;
                    RequireOneTask(payload);
                    Value value = CheckArgument(Expression(expected: payload), payload,
                        payload.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
                    Expect(";");
                    Line(indentation, AwaitStep($"{channel.Code}.WriteAsync({value.Code}, SourceHttpEnvironment.CurrentSourceCancellation())") + ";");
                }
                else if (Take("set"))
                {
                    Line(indentation, Assignment(set: true) + ";");
                    Expect(";");
                }
                else if (Take("for"))
                {
                    borrowObserver?.Unavailable("for-loop report requires update and condition edges");
                    // The body may run no times, so a field it sets is not set after it.
                    var fieldsBefore = new HashSet<string>(initializedFields, StringComparer.Ordinal);
                    nonRetiringFlowDepth++;
                    try { ForStatement(indentation); }
                    finally { nonRetiringFlowDepth--; }
                    SetFields(fieldsBefore);
                }
                else if (Take("rt"))
                {
                    Expect("cooperate");
                    Take(";");
                    RequireWaitingCleanup();
                    if (!method.Suspend || HasActiveLocalLoans || HasCallLoans || inStateGuard)
                        throw Error("EFFECT", "cooperation requires an admitted suspension frame without live loans");
                    if (method.ActorKey is null)
                        Line(indentation, "await SourceHttpEnvironment.CooperateAsync();");
                    else
                    {
                        if (InLocalActor || !httpActors.TryGetValue(method.ActorKey, out HttpActor? actor) || !actor.GeneralAsync)
                            throw Error("EFFECT", "actor cooperation requires an admitted suspendable HTTP receive frame");
                        Line(indentation, $"await {CurrentActorMail().Code}.Cooperate();");
                    }
                }
                else if (AtMatchStatement())
                {
                    Expect("match");
                    borrowObserver?.Unavailable("match ownership requires its typed arm graph");
                    returns = ReadChannelWriteMatch(indentation);
                }
                else if (Take("while"))
                {
                    borrowObserver?.Unavailable("while-loop report requires its condition edge");
                    var fieldsBefore = new HashSet<string>(initializedFields, StringComparer.Ordinal);
                    nonRetiringFlowDepth++;
                    string loopName = StartLoop(index);
                    Dictionary<Binding, BindingLiveness> before = LiveBindings();
                    conditionalDepth++;
                    int conditionStart = index;
                    Value condition = Expression();
                    RequireType(condition, Bool);
                    bool forever = index == conditionStart + 1 && tokens[conditionStart].Text == "true";
                    Take(";");
                    string closing = Take("{") ? "}" : "done";
                    if (closing == "done") Expect("do");
                    Line(indentation, $"while ({condition.Code})");
                    Line(indentation, "{");
                    scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                    var loop = new LoopFlow(loopName, before);
                    RequireLoopOwnersPreserved(loop);
                    loops.Add(loop);
                    bool bodyTerminates = Statements(indentation + 1, closing);
                    loops.RemoveAt(loops.Count - 1);
                    Expect(closing);
                    LeaveScope();
                    Line(indentation, "}");
                    // `while true` without a `break` ends only by returning.
                    forever &= loop.Breaks is null;
                    FinishLoop(loop, bodyTerminates, maySkip: !forever);
                    nonRetiringFlowDepth--;
                    SetFields(fieldsBefore);
                    if (forever) returns = terminators.Contains(Current.Text, StringComparer.Ordinal);
                }
                else if (Take("loop"))
                {
                    nonRetiringFlowDepth++;
                    if (method!.ActorKey is not null && !InMailActor && (InLocalActor || !httpActors[method.ActorKey].GeneralAsync))
                        throw Error("EFFECT", "actor loop requires a general actor receive frame");
                    if (method.Constructor) RequireCompleteConstructor();
                    string loopName = StartLoop(index);
                    Dictionary<Binding, BindingLiveness> before = LiveBindings();
                    Expect("{");
                    Line(indentation, "while (true)");
                    Line(indentation, "{");
                    scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                    var loop = new LoopFlow(loopName, before);
                    borrowObserver?.LoopStart(scopes.Count - 1);
                    loops.Add(loop);
                    bool bodyTerminates = Statements(indentation + 1, "}");
                    bool hasBreak = loop.Breaks is not null;
                    loops.RemoveAt(loops.Count - 1);
                    Expect("}");
                    // Preserve checked trailing code in the historical loop profile,
                    // while a final non-breaking loop has no callable fallthrough.
                    returns = !hasBreak && terminators.Contains(Current.Text, StringComparer.Ordinal);
                    LeaveScope();
                    Line(indentation, "}");
                    FinishLoop(loop, bodyTerminates, maySkip: false);
                    borrowObserver?.LoopEnd();
                    nonRetiringFlowDepth--;
                }
                else if (Take("break"))
                {
                    if (loops.Count <= loopBreakFloor) throw Error("FLOW", "break requires a local loop");
                    RequireUsedInLoop(loops[^1]);
                    RecordLoopBreak(loops[^1]);
                    borrowObserver?.LoopExit(scopes, Current.Offset, breaks: true);
                    Expect(";");
                    Line(indentation, "break;");
                    returns = true;
                }
                else if (Take("continue"))
                {
                    if (loops.Count <= loopBreakFloor) throw Error("FLOW", "continue requires a local loop");
                    RequireUsedInLoop(loops[^1]);
                    RequireLoopOwnersPreserved(loops[^1]);
                    borrowObserver?.LoopExit(scopes, Current.Offset, breaks: false);
                    Expect(";");
                    Line(indentation, "continue;");
                    returns = true;
                }
                else if (Take("drop!"))
                {
                    if (method!.ActorKey is not null || inStateGuard || taskCaptureScope >= 0)
                        throw Error("OWNERSHIP", "scalar drop requires an ordinary local binding outside actor or child-task capture");
                    Binding binding = Lookup(Name());
                    if (binding.Type != Int && binding.Type != Double && binding.Type != Bool)
                    {
                        borrowObserver?.Unavailable("resource-owning drop requires a deterministic destructor path");
                        throw Error("OWNERSHIP", "drop requires a resource-free scalar; owning resource cleanup is not admitted");
                    }
                    Expect(";");
                    // Logical scalar release has no destructor. Erase the
                    // local slot and invalidate it on every outgoing flow.
                    borrowObserver?.DropScalar(binding, Current.Offset);
                    binding.Live = false;
                    binding.Dropped = true;
                    RecordExceptionalMove(binding);
                    Line(indentation, binding.Code + " = default;");
                }
                else if (Take("stop!") || tokens[index + 1].Text == "!" && Take("stop"))
                {
                    borrowObserver?.Unavailable("actor lifecycle ownership is outside the reported profile");
                    if (tokens[index - 1].Text == "stop") Expect("!");
                    Value actor = Expression();
                    if (!actor.Type.ActorReference) throw Error("ACTOR", "stop! requires a typed actor reference");
                    Expect(";");
                    Line(indentation, actor.Code + ".Stop();");
                }
                else if (Take("try"))
                {
                    localActorInitConditionalDepth++;
                    nonRetiringFlowDepth++;
                    var initialized = new HashSet<string>(localActorInitialized, StringComparer.Ordinal);
                    try { returns = TryStatement(indentation); }
                    finally { localActorInitConditionalDepth--; nonRetiringFlowDepth--; }
                    if (InMailActor) SetInitialized(initialized);
                }
                else if (Take("panic") || Take("panic!"))
                {
                    if (mailActorKeys.Count == 0) Expect("new"); else Take("new");
                    Expect("Error"); Expect("(");
                    Value message = Expression(expected: Text);
                    RequireType(message, Text);
                    Expect(")"); Expect(";");
                    Line(indentation, $"throw Ores.Net.Runtime.GuestResults.Panic(Ores.Net.Runtime.GuestResults.CreateError({message.Code}));");
                    // Panic is terminal for this invocation, including inside
                    // an ordinary try. Keep only the lexical cleanup exit.
                    borrowObserver?.Return(ActiveLocalLoans, Current.Offset);
                    returns = true;
                }
                else if (Current.Text is "throw!" or "raise!")
                {
                    bool raises = Take("raise!");
                    if (raises) borrowObserver?.Unavailable("raise requires a graph of every exit");
                    else Expect("throw!");
                    Value error = Expression(expected: ErrorValue);
                    RequireFinished(raises);
                    // `throw! e` ends the use of `e`, as `return e` does.
                    if (error.Mode == Access.Place && error.Path.Length == 0 && (error.Type == ErrorValue || IsErrorClass(error.Type)))
                        error = ConsumeIntrinsicReceiver(error);
                    error = CheckArgument(error, ErrorValue, ParameterMode.ImplicitTake);
                    borrowObserver?.DropTemporary(error.ReportOwner, Current.Offset);
                    Expect(";");
                    Line(indentation, $"throw Ores.Net.Runtime.GuestResults.{(raises ? "Raise" : "Throw")}({error.Code});");
                    borrowObserver?.Throw(scopes, ActiveLocalLoans, Current.Offset);
                    returns = true;
                }

                else if (method.ActorKey is not null && !InMailActor && Current.Text == "await" &&
                    index + 1 < tokens.Count && tokens[index + 1].Text == "sleep")
                {
                    TimerContinuation(indentation, terminators);
                    returns = true;
                }
                else if (method!.Constructor && Current.Text == "self" && tokens[index + 1].Text == "." && tokens[index + 3].Text == "=")
                {
                    initializingField = true;
                    Value place;
                    try { place = Prefix(); }
                    finally { initializingField = false; }
                    if (place.Binding != selfBinding || !place.Path.StartsWith(".", StringComparison.Ordinal) ||
                        place.Path[1..].Contains('.') || place.Path.EndsWith("[]", StringComparison.Ordinal))
                        throw Error("INIT", "constructor initialization requires a direct self field");
                    string fieldName = place.Path[1..];
                    if ((initializedFields.Contains(fieldName) || loops.Count != 0) && !classes[method.Owner!].Fields.Exists(field => field.Name == fieldName && field.Rebind))
                        throw Error("INIT", "field initialized more than once: " + fieldName);
                    Expect("=");
                    Value value = Expression(expected: place.Type);
                    value = CheckArgument(value, place.Type,
                        place.Type.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
                    Expect(";");
                    initializedFields.Add(fieldName);
                    Line(indentation, $"{place.Code} = {value.Code};");
                }
                else if (AtPlainAssignment())
                {
                    Line(indentation, Assignment(set: false) + ";");
                    Expect(";");
                }
                else
                {
                    Value call = Expression();
                    Expect(";");
                    if (call.Type == DeliveryReportType) throw Error("UNUSED", "a DeliveryReport must be read");
                    if (MustUse(call.Type) is { } unused) throw Unused(unused);
                    // An error that nobody looks at is a bug (atto-spec pipeline-effect-proof-v1,
                    // "Static must-handle policy"). The answer to a send or a reply may go unused.
                    if (call.Type.Result && call.Type.Error != SendErrorType && call.Type != new NominalType("Result", Bool, RequestErrorType))
                        throw Error("UNUSED", "E_UNUSED: a Result must be used: match it, return it, or call unwrap or is_err");
                    Line(indentation, call.Type.Void ? call.Code + ";" : "_ = " + call.Code + ";");
                }
            }
            if (!returns) RequireUsed(scopes[^1].Values);
            return returns;
        }

        // The fields a constructor has set on the current path.
        private void SetFields(HashSet<string> fields)
        {
            initializedFields.Clear();
            initializedFields.UnionWith(fields);
        }

        private bool AtNegatedIf() => Current.Text is "ifnot" or "unless" &&
            tokens[index + 1].Text is not ("." or "," or ")" or ";" or "=" or "(" or "[" or "<-");

        /// <summary>
        /// A statement `if`. Braces end it on their own; the keyword forms `if c do ... fi` and
        /// `do if c then ... fi` end at `fi`.
        /// </summary>
        private bool IfStatement(int indentation, bool negated = false, bool prefixDo = false)
        {
            Value condition = Expression();
            RequireType(condition, Bool);
            // `if ready; do` and `if ready do` mean the same.
            bool braced = !prefixDo && !Take(";") && Take("{");
            bool suffixDo = !braced && !prefixDo && Take("do");
            if (!braced && !suffixDo) Expect("then");
            var fieldsBefore = new HashSet<string>(initializedFields, StringComparer.Ordinal);
            Dictionary<Binding, BindingLiveness> before = LiveBindings();
            borrowObserver?.IfStart();
            Line(indentation, negated ? $"if (!({condition.Code}))" : $"if ({condition.Code})");
            Line(indentation, "{");
            var initializedBefore = new HashSet<string>(localActorInitialized, StringComparer.Ordinal);
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            bool trueReturns = braced ? Statements(indentation + 1, "}") :
                Statements(indentation + 1, "elif", "else", "fi");
            LeaveScope();
            Dictionary<Binding, BindingLiveness> afterTrue = LiveBindings();
            Line(indentation, "}");
            if (braced) Expect("}");
            var fieldsTrue = new HashSet<string>(initializedFields, StringComparer.Ordinal);
            SetFields(fieldsBefore);
            Restore(before);
            var initializedTrue = new HashSet<string>(localActorInitialized, StringComparer.Ordinal);
            SetInitialized(initializedBefore);
            borrowObserver?.IfElse();
            bool falseReturns = false;
            bool elif = !braced && Take("elif");
            if (elif)
            {
                Line(indentation, "else");
                Line(indentation, "{");
                falseReturns = IfStatement(indentation + 1, prefixDo: prefixDo);
                Line(indentation, "}");
            }
            else if (Take("else"))
            {
                if (braced) Expect("{");
                // `else do if` starts a nested statement; any other `else do` is one marker.
                else if (suffixDo && Current.Text == "do" && tokens[index + 1].Text is
                    not ("if" or "ifnot" or "unless" or "match" or "task")) index++;
                Line(indentation, "else");
                Line(indentation, "{");
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                falseReturns = Statements(indentation + 1, braced ? "}" : "fi");
                LeaveScope();
                Line(indentation, "}");
                if (braced) Expect("}");
            }
            if (!braced && !elif) Expect("fi");
            Dictionary<Binding, BindingLiveness> afterFalse = LiveBindings();
            if (falseReturns) SetFields(fieldsTrue);
            else if (!trueReturns) initializedFields.IntersectWith(fieldsTrue);
            if (falseReturns) SetInitialized(initializedTrue);
            else if (!trueReturns) localActorInitialized.IntersectWith(initializedTrue);
            if (trueReturns) Restore(afterFalse);
            else if (falseReturns) Restore(afterTrue);
            else
            {
                RequireReportedLoanJoin(afterTrue, afterFalse);
                Join(afterTrue, afterFalse);
            }
            borrowObserver?.IfEnd();
            return trueReturns && falseReturns;
        }

        private void Local(int indentation) => Line(indentation, LocalDeclaration() + ";");

        private string LocalDeclaration()
        {
            var (type, local, value) = LocalParts();
            return $"{type} {local} = {value}";
        }

        private (string Type, string Local, string Value) LocalParts()
        {
            bool mutable = Take("let");
            bool val = !mutable && Take("val");
            if (!mutable && !val) Expect("const");
            bool mutQualifier = Take("mut");
            NominalType? annotation = null;
            string name;
            if (Current.Text == "InvertedArray" && tokens[index + 1].Text == "<" || AtDoubleType ||
                Current.Text is "int" or "bool" or "String" or "string" or "Shared" or "Array" or "Option" or "Result" or
                "Future" or "TaskFuture" or "ActorRef" or "ActorTargets" or "ActorTargetsBuilder" or "ActorSlot" or "RequestError" or "ProtocolHandle" or "Channel" or "HttpExchange" or "HttpHandler" or "HttpServer" or "HttpResponse" or "IoError" or "Error" or "SelectPlan" or "SelectResult" or "TryWriteResult" or "Bytes" or "NioListener" or "NioConnection" or "NioReader" or "NioWriter" ||
                classes.ContainsKey(currentScope.Canonical(Current.Text)) || errorClasses.ContainsKey(currentScope.Canonical(Current.Text)) || FindEnum(Current.Text) is not null ||
                Current.Text == "DeliveryReport" && usesTargets || AtFunctionType() || AtListType || typeArguments?.ContainsKey(Current.Text) == true ||
                templates.ContainsKey(currentScope.Canonical(Current.Text)) ||
                aliases.ContainsKey((currentScope, Current.Text)) && tokens[index + 1].Text is not ("=" or ":" or "as") ||
                currentScope.Imports.ContainsKey(Current.Text) && index + 1 < tokens.Count && tokens[index + 1].Text == ".")
            {
                annotation = ReadType();
                name = Name();
            }
            else
            {
                name = Name();
                if (Take(":") || Take("as")) annotation = ReadType();
            }
            bool arrow = Take("<-"), pair = annotation is null && Current.Text == PairArrow;
            if (!arrow && !pair) Expect("=");
            // `val pending = later(1);` keeps the call for a later `await`.
            if (!arrow && !pair && annotation is null or { Future: true }) keptCallAt = index;
            // `const x := 5;` is `const x = x := 5;`.
            Value value = arrow ? ArrowValue(annotation) : pair ? PairValue($"\"{name}\"", null) : Expression(expected: annotation);
            if (annotation is not null) value = TaskReceipt(value, annotation);
            RequireRetainableValue(value);
            NominalType type = annotation ?? value.Type;
            if (value.Type.Row && type == ElementOf(value.Type)) type = value.Type;
            if (!type.Row) ValidateType(type);
            RequireType(value, type);
            // A named target list can be given away with take!, like an owner.
            bool owner = type.Owned && value.Mode == Access.Owned || type.Targets;
            bool borrowed = type.Owned && value.Mode == Access.Borrow;
            if (type.Owned && !owner && !borrowed)
                throw Error("OWNERSHIP", "owning local requires new, share! or take!; implicit alias denied");
            if (borrowed && value.Binding is null)
                throw Error("BORROW", "loan from a temporary cannot escape its expression");
            // Local binding capability table v2: let controls root replacement.
            // val requests const mut. Neither ownership nor a new binding alone
            // grants write access through const, plain let, or a read loan.
            // A later `set` can make the local an owner, so it is declared as one.
            bool lends = arrow && borrowed && mutable;
            bool writable = (val || mutQualifier) && !type.Shared &&
                (owner || borrowed && value.Writable);
            if (mutQualifier && type.Owned && !writable && !lends)
                throw Error("BORROW", "mutable local qualifier requires writable authority");
            Expect(";");
            if (borrowed)
            {
                if (writable) EnsureWritable(value);
                else EnsureReadable(value);
            }
            if (lends)
            {
                borrowObserver?.Unavailable("an arrow loan can end at a later set");
                Binding local = Bind(name, type, true, true, mutQualifier && !type.Shared);
                Loan held = ReturnedOrLexicalLoan(value, value.Binding!, false);
                held.Borrower = local;
                local.Borrow(held);
                return (TypeCode(type), local.Code, value.Code);
            }
            Loan? loan = borrowed && value.Binding is { } root ? ReturnedOrLexicalLoan(value, root, writable) : null;
            Binding binding = Bind(name, type, owner, mutable, writable, loan, value.ResponseFuture, value.ReportOwner);
            return (TypeCode(type), binding.Code, value.Code);
        }

        /// <summary>`set a &lt;- b` for a variable, and `self.f = b` for a field. An arrow always needs `set`.</summary>
        private string Assignment(bool set)
        {
            borrowObserver?.Unavailable("assignment ownership graph requires explicit reinitialization");
            int placeStart = index;
            Value place;
            parsingAssignmentTarget = true;
            try
            {
                // A whole mutable owner can be initialized again after a
                // move. Only a direct binding assignment has this right;
                // projection and compound targets still require a live base.
                place = index + 1 < tokens.Count && tokens[index + 1].Text is "<-" or "="
                    ? BindingPlace(Lookup(Name(), allowReinitialize: true))
                    : Prefix();
            }
            finally { parsingAssignmentTarget = false; }
            if (!set && Current.Text == "<-") throw ArrowNeedsSet(place.Element is not null);
            if (Current.Text == "=" && index == placeStart + 1) throw Error("ASSIGN_NEEDS_ARROW", AssignNeedsArrow(tokens[placeStart].Text));
            if (place.Type.Row)
            {
                if (!Take("<-")) Expect("=");
                return ReplaceRow(place).Code;
            }
            if (place.Element is { } element && Current.Text is "=" or "<-") return SetElement(element.List, element.Index);
            bool fixedField = InitializesFixedField(place);
            if (!fixedField && !place.Rebind && place.Path.Length != 0 &&
                (place.ReadonlyIntermediate || place.Binding is { Owns: true, Writable: false }))
                throw Error("MUTABILITY", "interior assignment requires writable referent authority");
            if (!fixedField && !place.Rebind)
                throw Error("OWNERSHIP", "assignment requires a rebindable place");
            if (HasConflictingLoan(place, mutable: true))
                throw Error("BORROW", "assignment conflicts with an active loan");
            if (Take("++") || Take("--"))
            {
                if (place.Type != Int && place.Type != Double) throw Error("TYPE", "increment requires int or double");
                string one = place.Type == Int ? "1L" : "1D";
                string sign = tokens[index - 1].Text == "++" ? "+" : "-";
                if (place.Row is not null)
                {
                    RequirePureRow(placeStart);
                    return $"{place.Row.Code}.Set_{place.Row.Field}(checked({place.Code} {sign} {one}))";
                }
                return $"{place.Code} = checked({place.Code} {sign} {one})";
            }
            string? compound = null;
            if (Current.Text is "+" or "-" && tokens[index + 1].Text == "=")
            {
                if (place.Row is not null) RequirePureRow(placeStart);
                compound = Current.Text;
                index += 2;
            }
            bool arrow = compound is null && Take("<-");
            if (compound is null && !arrow) Expect("=");
            if (compound is not null && place.Type != Int && place.Type != Double) throw Error("TYPE", "compound assignment requires int or double");
            int valueStart = index;
            Value value = arrow ? ArrowValue(place.Type, place) : Expression(expected: place.Type);
            if (arrow && value.Mode == Access.Borrow && place.Type.Owned)
            {
                if (place.Path.Length != 0)
                    throw Error("OWNERSHIP", "a field owns its value; write take! to move one into it, or copy! to copy it");
                if (place.Binding is { DeclaredOwner: true }) return LendToLocal(place, value);
            }
            if (compound is not null)
            {
                if (value.Type != Int || place.Type == Int) RequireType(value, place.Type);
                value = value with { Type = place.Type, Code = $"checked({place.Code} {compound} {value.Code})", Mode = Access.Value };
            }
            bool skipped = SkippedAfterRestart(place);
            if (InLocalActorInit && inStateGuard && (InMailActor || localActorInitConditionalDepth == 0) && loops.Count == 0 && place.Binding?.Type.Name == localActors[method!.ActorKey!].State?.Name &&
                place.Path.StartsWith(".", StringComparison.Ordinal) && !place.Path[1..].Contains('.'))
                localActorInitialized.Add(place.Path[1..]);
            value = CheckArgument(value, place.Type,
                place.Type.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
            if (place.Row is not null) return SetRowField(place, value, valueStart);
            if ((place.Type.Owned || place.Type.Targets) && place.Path.Length == 0 && place.Binding is { } binding)
            {
                if (!binding.DeclaredOwner) throw Error("OWNERSHIP", "replacement requires an owning local");
                if (binding.Pending && MustFinish(place.Type)) throw Unused(MustUse(place.Type)!);
                foreach ((_, HashSet<Binding> replaced) in tryScopes) replaced.Add(binding);
                string replacement = ReplaceLocal(place, value);
                binding.Own();
                binding.SelectedValueLive = true;
                return replacement;
            }
            else if (place.Path.Length == 0 && place.Type.Copy && place.Binding is { } plain) plain.Live = true;
            else if (place.Binding is { } projectionOwner)
                projectionOwner.MovedProjections.RemoveWhere(path => path == place.Path || path.StartsWith(place.Path + ".", StringComparison.Ordinal));
            if (skipped) return $"if (!actorState.Restarted) {place.Code} = {value.Code}";
            return place.Type == BytesType
                ? $"GuestBytes.Replace(ref {place.Code}, {value.Code})" : $"{place.Code} = {value.Code}";
        }

        private static string AssignNeedsArrow(string name) => OresStructuredParser.AssignNeedsArrow(name);

        private FormatException ArrowNeedsSet(bool element) => Error("ARROW_NEEDS_SET", element
            ? "an element is replaced with `=`, as in `items[0] = value`"
            : "write `set` before the name, as in `set a <- value`, or `let` to declare a new name");

        // `list[at] = value`, which is `list.set(at, value)`.
        private string SetElement(Value list, string at)
        {
            if (!Take("<-")) Expect("=");
            EnsureWritable(list);
            NominalType type = list.Type.Argument!;
            Value value = CheckArgument(Expression(expected: type), type, type.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
            // The value may have moved or lent the list.
            if (list.Binding is { Live: false }) throw Error("MOVED", "the new element moved the list it is for");
            EnsureWritable(list);
            return type == BytesType ? $"GuestBytes.ReplaceElement({list.Code}, {at}, {value.Code})" : $"{list.Code}.Set({at}, {value.Code})";
        }

        // Opens a loop body and returns the word that closes it.
        private string LoopBody()
        {
            if (Take("do")) return "done";
            Expect("{");
            return "}";
        }

        private void ForStatement(int indentation)
        {
            // The brackets are optional in `for const item of items { ... }`.
            bool bracketed = Take("(");
            if (!bracketed && Current.Text is not ("const" or "borrow!")) Expect("(");
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            Dictionary<Binding, BindingLiveness> beforeLoop;
            string loopName;
            Loan? iterationLoan = null;
            string close;
            if (Current.Text is "const" or "borrow!")
            {
                bool exclusive = Take("borrow!") ? Take("mut") : !Take("const");
                string elementName = Name();
                int annotated = Take(":") ? index : -1;
                NominalType? annotation = annotated < 0 ? null : ReadType();
                if (!Take("in")) Expect("of");
                Value array = Expression();
                if (!array.Type.Array && !array.Type.Inverted) throw Error("TYPE", "for-of requires Array or InvertedArray");
                if (annotation is not null && annotation != array.Type.Argument)
                    throw Error("TYPE", $"expected {DescribeType(annotation)}, found {DescribeType(array.Type.Argument!)}");
                if (array.Type.Inverted && array.Binding is null)
                    throw Error("INVERTED", "a row of a temporary InvertedArray cannot be borrowed; give the array a name");
                if (exclusive && (array.Type.Argument!.Copy || array.Binding is null))
                    throw Error("BORROW", "loan requires a live reference place");
                if (bracketed) Expect(")");
                close = LoopBody();
                var element = array.Type.Inverted ? RowType(array.Type.Argument!) : array.Type.Argument!;
                Binding elementBinding = Bind(elementName, element, false, false, writable: exclusive);
                loopElements.Add(elementBinding);
                if (exclusive) EnsureWritable(array);
                else EnsureReadable(array);
                if (array.Binding is { } owner)
                {
                    iterationLoan = new Loan(owner, array.Path, exclusive);
                    localLoans.Add(iterationLoan);
                }
                loopName = StartLoop(index);
                beforeLoop = LiveBindings();
                Line(indentation, $"foreach ({TypeCode(element)} {elementBinding.Code} in {array.Code}.Entries)");
            }
            else
            {
                conditionalDepth++;
                string initializer = LocalDeclaration();
                loopName = StartLoop(index);
                beforeLoop = LiveBindings();
                Value condition = Expression();
                RequireType(condition, Bool);
                Expect(";");
                string update = Assignment(set: Take("set"));
                Expect(")");
                close = LoopBody();
                Line(indentation, $"for ({initializer}; {condition.Code}; {update})");
            }
            Line(indentation, "{");
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            var loop = new LoopFlow(loopName, beforeLoop);
            RequireLoopOwnersPreserved(loop);
            loops.Add(loop);
            bool bodyTerminates = Statements(indentation + 1, close);
            loops.RemoveAt(loops.Count - 1);
            Expect(close);
            LeaveScope();
            Line(indentation, "}");
            if (iterationLoan is not null) localLoans.Remove(iterationLoan);
            FinishLoop(loop, bodyTerminates, maySkip: true);
            LeaveScope();
        }

        private Value Expression(int precedence = 0, NominalType? expected = null, ParameterMode? argumentMode = null,
            bool awaitOperand = false)
        {
            if (++depth > MaxDepth) throw Error("LIMIT", "expression nesting");
            NominalType? previousExpected = expectedExpression;
            expectedExpression = expected;
            bool returned = precedence == 0 && returnedAt == index;
            bool kept = precedence == 0 && keptCallAt == index;
            try
            {
                if (precedence == 0 && AtPair) return PairLiteral(expected);
                Value left = Prefix(argumentMode, awaitOperand);
                EnsureReadable(left);
                while (OperatorPriority(NominalOperator()) is int priority && priority > precedence)
                {
                    string op = NominalOperator();
                    index += op is "<<<" or ">>>" ? 3 : 1;
                    Dictionary<Binding, BindingLiveness>? before = op is "&&" or "||" ? LiveBindings() : null;
                    if (before is not null) borrowObserver?.IfStart();
                    if (before is not null) conditionalDepth++;
                    if (AtTaggedComparison(op, left))
                    {
                        left = TaggedComparison(op, left);
                        continue;
                    }
                    // `p == Poll.Pending`: the left side says which Poll it is.
                    Value right = Expression(priority, left.Type.Enum ? left.Type : null);
                    if (before is not null) conditionalDepth--;
                    if (before is not null)
                    {
                        RequireReportedLoanJoin(before, LiveBindings());
                        Join(before, LiveBindings()); borrowObserver?.IfElse(); borrowObserver?.IfEnd();
                    }
                    left = Binary(op, left, right);
                }
                if (precedence == 0)
                {
                    while (Take("|>")) left = ReadStreamPipe(left);
                    if (Take("pipe")) left = ReadActorPipe(left);
                }
                if (precedence == 0 && Take("?"))
                {
                    borrowObserver?.Unavailable("conditional expression requires typed result ownership join");
                    RequireType(left, Bool);
                    conditionalDepth++;
                    Dictionary<Binding, BindingLiveness> before = LiveBindings();
                    if (returned) returnedAt = index;
                    if (kept) keptCallAt = index;
                    Value yes = Expression(expected: expected, argumentMode: argumentMode, awaitOperand: awaitOperand);
                    Expect(":");
                    Dictionary<Binding, BindingLiveness> afterYes = LiveBindings();
                    Restore(before);
                    if (returned) returnedAt = index;
                    if (kept) keptCallAt = index;
                    Value no = Expression(expected: expected ?? yes.Type, argumentMode: argumentMode, awaitOperand: awaitOperand);
                    RequireType(no, yes.Type);
                    if (yes.Type.Row) throw RowEscapes("a choice cannot give a stored row");
                    if (yes.Mode != no.Mode && yes.Type.Owned)
                        throw Error("OWNERSHIP", "conditional arms have differing ownership modes");
                    if (yes.Type.Owned && yes.Mode != Access.Owned &&
                        (yes.Binding is null || yes.Binding != no.Binding || yes.Path != no.Path))
                        throw Error("BORROW", "conditional loan must preserve a single proven origin");
                    conditionalDepth--;
                    Join(afterYes, LiveBindings());
                    return new Value(yes.Type, yes.Mode, $"({left.Code} ? {yes.Code} : {no.Code})",
                        yes.Type.Owned && yes.Mode != Access.Owned ? yes.Binding : null,
                        yes.Writable && no.Writable, Path: yes.Path,
                        BorrowedResponseFuture: yes.BorrowedResponseFuture || no.BorrowedResponseFuture,
                        RequiresImmediateAwait: yes.RequiresImmediateAwait || no.RequiresImmediateAwait,
                        StartedCall: yes.StartedCall || no.StartedCall,
                        ExplicitBorrow: yes.ExplicitBorrow && no.ExplicitBorrow,
                        ReturnedReadBorrow: yes.ReturnedReadBorrow || no.ReturnedReadBorrow,
                        ExplicitOwnershipTransfer: yes.ExplicitOwnershipTransfer || no.ExplicitOwnershipTransfer);
                }
                return returned ? MoveReturned(left, expected) : left;
            }
            finally { expectedExpression = previousExpected; depth--; }
        }

        // `return p` gives away what the local owns, as `return take! p` does. That also
        // holds where p is the payload of Some, Ok or Err, or an arm of a conditional or
        // a match, if that is what returns. This is the token where such an operand starts.
        private int returnedAt = -1;

        // The token where an operand starts that may keep a suspending call, to await it
        // later. Everywhere else the call waits and gives its value.
        private int keptCallAt = -1;
        private int returnedMoves;

        private Value ReturnOperand(NominalType? expected)
        {
            int previous = returnedAt;
            returnedAt = index;
            try { return Expression(expected: expected); }
            finally { returnedAt = previous; }
        }

        private Value MoveReturned(Value value, NominalType? expected)
        {
            if (value.Path.Length != 0 || CopyableSum(value.Type)) return value;
            if (value is { Type.Owned: true, Binding: { KeptByLambda: true } kept })
                throw Error("OWNERSHIP", $"a lambda can be called again, so its body cannot return `{kept.Name}`; only lend it");
            if (value.Mode != Access.Place || expected is not null && value.Type != expected &&
                !Implements(value.Type, expected) && !ExtendsError(value.Type, expected)) return value;
            returnedMoves++;
            return ConsumeIntrinsicReceiver(value);
        }

        private bool AtReturnedEnd() =>
            Current.Text is ";" or ")" or ":" or "," or "}" or "on" or "is" or "else" or "elif" or "fi" or "end";

        private string NominalOperator()
        {
            string token = Current.Text;
            if (token is "<" or ">" && index + 2 < tokens.Count &&
                tokens[index + 1].Text == token && tokens[index + 2].Text == token &&
                tokens[index + 1].Offset == Current.Offset + 1 &&
                tokens[index + 2].Offset == Current.Offset + 2)
                return token + token + token;
            return token;
        }

        private static int? OperatorPriority(string op) => op switch
        {
            "||" => 1,
            "&&" => 2,
            "|" => 3,
            "^^" => 4,
            "&" => 5,
            "is" or "eq" or "neq" or "==" or "!=" or "!eq" => 6,
            "<" or ">" or "<=" or ">=" => 7,
            "<<<" or ">>>" or "ashr" => 8,
            "+" or "-" => 9,
            "*" or "/" => 10,
            _ => null
        };

        private Value Prefix(ParameterMode? argumentMode = null, bool awaitOperand = false)
        {
            if (Current.Text == "mut")
                throw Error("BORROW", "E_CALLSITE_MUT_REQUIRES_BORROW: mut is a declaration qualifier; use borrow! at the callsite");
            if (Current.Text == "Integer" && index + 2 < tokens.Count &&
                tokens[index + 1].Text == "." && tokens[index + 2].Text == "div_trunc")
            {
                index += 3;
                Expect("(");
                Value dividend = Expression();
                Expect(",");
                Value divisor = Expression();
                Expect(")");
                RequireType(dividend, Int); RequireType(divisor, Int);
                return new Value(Int, Access.Value, $"checked({dividend.Code} / {divisor.Code})");
            }
            if (Take("trap!"))
            {
                borrowObserver?.Unavailable("trapped result requires checked success and exception edges");
                return ReadTrapExpression(keepOption: Take("?"));
            }
            if (Take("try"))
            {
                if (Take("writech")) return ReadImmediateChannelWrite();
                Expect("readch");
                if (Current.Text != "stdio") return ReadImmediateChannelRead();
                if (!method!.Suspend || method.ActorKey is not null || inStateGuard || HasActiveLocalLoans || HasCallLoans)
                    throw Error("EFFECT", "immediate stdin read requires an admitted process continuation without active loans");
                Expect("stdio"); Expect("."); Expect("in");
                return new Value(new NominalType("Option", LineResultType), Access.Owned, "GuestProcessIo.TryReadLine()", Writable: true);
            }
            if (Take("nb") || Take("nb!")) return ReadPendingChannelOperation();
            if (Take("readch"))
            {
                borrowObserver?.Unavailable("channel read graph requires its typed receipt");
                RequireWaitingCleanup();
                if (!method!.Suspend || method.ActorKey is not null || inStateGuard || HasActiveLocalLoans || HasCallLoans)
                    throw Error("EFFECT", "stdin read requires an admitted suspended root without active loans");
                if (Take("stdio")) { Expect("."); Expect("in"); }
                else if (Take("process")) { Expect("."); Expect("stdin"); }
                else
                {
                    Value channel = Prefix();
                    if (!channel.Type.Channel) throw Error("TYPE", "readch requires a typed channel or stdin");
                    NominalType value = channel.Type.Argument!;
                    return new Value(value, value.Owned ? Access.Owned : Access.Value,
                        $"({AwaitStep($"{channel.Code}.ReadAsync(SourceHttpEnvironment.CurrentSourceCancellation())")})", Writable: value.Owned);
                }
                return new Value(new NominalType("Result", new NominalType("Option", Text), IoErrorValue),
                    Access.Owned, $"({AwaitStep("GuestProcessIo.ReadLineAsync()")})", Writable: true);
            }
            if (Take("await"))
            {
                if (Take("select"))
                {
                    borrowObserver?.Unavailable("static select requires checked winning and losing receipt graphs");
                    return ReadSelectExpression();
                }
                int effects = evaluatedEffects;
                Value awaited = AwaitValue(Prefix(awaitOperand: true));
                evaluatedEffects++;
                return AtEarlyReturn() ? Postfix(EarlyReturn(awaited, effects)) : awaited;
            }
            if (Take("!") || Current.Text == "not" && Take("not"))
            {
                Value operand = Prefix();
                RequireType(operand, Bool);
                return new Value(Bool, Access.Value, $"!({operand.Code})");
            }
            if (Take("~"))
            {
                Value operand = Prefix();
                RequireType(operand, Int);
                return new Value(Int, Access.Value, $"~({operand.Code})");
            }
            if (Take("-"))
            {
                if (ReadInteger(true, out string? number)) return new Value(Int, Access.Value, number!);
                Value operand = Prefix();
                if (operand.Type == Double) return new Value(Double, Access.Value, $"(-({operand.Code}))");
                RequireType(operand, Int);
                return new Value(Int, Access.Value, $"checked(-({operand.Code}))");
            }
            if (Take("share!"))
            {
                borrowObserver?.Unavailable("frozen shared identity requires its checked graph");
                Value operand = Prefix();
                if (operand.Type.Shared)
                {
                    EnsureReadable(operand);
                    if (operand.Mode is Access.Value or Access.Owned)
                        throw Error("SHARE", "share! requires an existing shared handle");
                    return new Value(operand.Type, Access.Owned, operand.Code, ExplicitOwnershipTransfer: true);
                }
                if (operand.Mode != Access.Owned || !classes.TryGetValue(operand.Type.Name, out Class? owner) ||
                    !Frozen(owner))
                    throw Error("SHARE", "share! requires a fresh recursively immutable nominal value");
                var type = new NominalType("Shared", operand.Type);
                return new Value(type, Access.Owned, $"new {TypeCode(type)}({operand.Code})", ExplicitOwnershipTransfer: true);
            }
            if (Take("take!"))
            {
                Value operand;
                guardMoveDepth++;
                try { operand = Prefix(); }
                finally { guardMoveDepth--; }
                Binding? binding = operand.Binding;
                evaluatedEffects++;
                if (operand.Type.Targets && operand.Path.Length == 0 && binding is not null)
                {
                    bool parameterOfInit = InMailActorInit && scopes[0].ContainsValue(binding);
                    if (!binding.Owns && !parameterOfInit) throw Error("OWNERSHIP", "take! requires an owning local place");
                    binding.Live = false;
                    RecordExceptionalMove(binding);
                    return new Value(operand.Type, Access.Value, operand.Code);
                }
                // In a generic declaration a moved T may turn out to be copyable.
                if (typeArguments is not null && operand.Type.Copy)
                {
                    EnsureReadable(operand);
                    if (operand.Path.Length == 0 && binding is not null) binding.Live = false;
                    return new Value(operand.Type, Access.Value, operand.Code);
                }
                if (binding is { KeptByLambda: true })
                    throw Error("OWNERSHIP", $"a lambda can be called again, so its body cannot take `{binding.Name}` away; only lend it");
                if (operand.MoveCode is { } move)
                {
                    if (binding is not null && StateArrayPlace(binding, operand))
                        throw Error("OWNERSHIP", "an array cannot be moved out of actor state; change it in place, or put another one there");
                    borrowObserver?.Unavailable("partial move requires the projected ownership graph");
                    if (binding is null || !(binding.Owns || binding == selfBinding || inStateGuard && binding.Writable || (InMailActor || InStageActor && !inStateGuard) && binding.Type.Name == "ActorMail" && operand.Path == ".value"))
                        throw Error("OWNERSHIP", "projection move requires its live owner or exclusive state place");
                    if (binding.MovedProjections.Any(path => Overlaps(path, operand.Path)))
                        throw Error("MOVED", $"`{binding.Name}{operand.Path}` has already moved");
                    if (HasConflictingLoan(operand, mutable: true))
                        throw Error("BORROW", $"cannot move `{binding.Name}{operand.Path}` while it is borrowed");
                    if (binding.Type == SelectResultType && operand.Path == ".value")
                    {
                        if (!binding.SelectedValueLive) throw Error("MOVED", "selection value already moved");
                        binding.SelectedValueLive = false;
                    }
                    else binding.MovedProjections.Add(operand.Path);
                    RecordExceptionalMove(binding);
                    return new Value(operand.Type, Access.Owned, move, Writable: true, ExplicitOwnershipTransfer: true);
                }
                // An int, a string or an enum of plain data is a value, so taking one only ends the use of the name.
                if (operand.Type.Copy && operand.Path.Length == 0 && binding is not null)
                {
                    EnsureReadable(operand);
                    binding.Live = false;
                    RecordExceptionalMove(binding);
                    return operand with { Mode = Access.Value, Binding = null, Rebind = false, Writable = false };
                }
                if (binding is null || !binding.Owns || operand.Mode != Access.Place)
                    throw Error("OWNERSHIP", "take! requires an owning local place");
                EnsureReadable(operand);
                int reportOwner = borrowObserver?.Move(binding, Current.Offset) ?? 0;
                if (HasConflictingLoan(operand, mutable: true))
                    throw Error("BORROW", "cannot move an owner borrowed by an active loan");
                binding.Live = false;
                RecordExceptionalMove(binding, reportOwner);
                return new Value(operand.Type, Access.Owned, $"OwnedMove.Take(ref {operand.Code})",
                    Writable: !operand.Type.Shared, ReportOwner: reportOwner, ExplicitOwnershipTransfer: true);
            }
            if (Take("borrow!"))
            {
                // Lexical loans keep their explicit qualifier. At a call, the
                // already resolved formal can also direct a plain borrow! to
                // request exclusive authority from an existing writable place.
                bool writable = Take("mut") || argumentMode is ParameterMode.MutBorrow or ParameterMode.TerminalExchange;
                Value operand;
                if (!writable) guardReadBorrowDepth++;
                try { operand = Prefix(); }
                finally { if (!writable) guardReadBorrowDepth--; }
                if (!operand.Type.Owned || operand.Mode == Access.Owned)
                    throw Error("BORROW", "loan requires a live reference place");
                if (writable) EnsureWritable(operand);
                if (!writable) EnsureReadable(operand);
                return new Value(operand.Type, Access.Borrow, operand.Code, operand.Binding, writable,
                    Path: operand.Path, ExplicitBorrow: true, ReturnedReadBorrow: operand.ReturnedReadBorrow);
            }
            if (Current.Text is "copy!" or "copy!!")
            {
                borrowObserver?.Unavailable("explicit copy requires a typed copy result event");
                index++;
                Value operand = Prefix();
                if (!operand.Type.Copy)
                    throw Error("COPY", "copy requires a verified Copy trait; Shared uses share!");
                EnsureReadable(operand);
                return new Value(operand.Type, Access.Value, operand.Code);
            }
            int effectsBefore = evaluatedEffects;
            int movesBefore = returnedAt == index ? returnedMoves : -1;
            bool kept = keptCallAt == index;
            Value primary = Primary(argumentMode, awaitOperand);
            // `return Ok(p).is_ok()` does not return the wrapped value, so it moves nothing.
            if (movesBefore >= 0 && returnedMoves != movesBefore && !AtReturnedEnd())
                throw Error("OWNERSHIP", "only a returned value moves without take!; this one is used first");
            Value checkedOperand = Postfix(primary);
            kept = kept && OperatorPriority(NominalOperator()) is null && Current.Text is not ("?" or "|>" or "pipe");
            if (!awaitOperand && !kept) checkedOperand = WaitForCall(checkedOperand);
            while (!awaitOperand && AtEarlyReturn()) checkedOperand = Postfix(EarlyReturn(checkedOperand, effectsBefore));
            // What follows the parenthesis decides, so the operand around it checks this.
            bool grouped = kept && checkedOperand.StartedCall && Current.Text == ")";
            if (checkedOperand.MustAwait is { } lost && !awaitOperand && !grouped) throw Error("PROTOCOL", lost);
            if (checkedOperand.RequiresImmediateAwait && !awaitOperand && !grouped)
            {
                borrowObserver?.Unavailable("retained borrowed call rejected by the immediate-await source contract");
                throw Error("BORROW", "the join of a thread, and a suspending call that borrows a parameter or receiver or is given a function, must be awaited immediately");
            }
            return checkedOperand;
        }

        private Value Primary(ParameterMode? argumentMode, bool awaitOperand)
        {
            bool returned = returnedAt == index;
            if (Current.Text is "Some" or "None" or "Ok" or "Err" or "spawn" or "emit" or "Channel" or "SelectPlan" or
                "String" or "string" or "Bytes" or "network" or "Tuple" or "tuple" or "Array" or "http" or "stdio")
                borrowObserver?.Unavailable("aggregate or hosted operation requires its complete checked ownership graph");
            bool kept = keptCallAt == index;
            if (Take("("))
            {
                if (AtTupleElements()) return TupleConstructor();
                if (kept) keptCallAt = index;
                if (returned) returnedAt = index;
                // Only grouping preserves the direct await operand. Argument, trap,
                // selection and other nested expressions check their own use.
                Value result = Expression(expected: expectedExpression, argumentMode: argumentMode,
                    awaitOperand: awaitOperand);
                Expect(")");
                return result with { Code = "(" + result.Code + ")" };
            }
            if (Take("true")) return new Value(Bool, Access.Value, "true");
            if (Take("false")) return new Value(Bool, Access.Value, "false");
            if (ReadDouble(out string? real)) return new Value(Double, Access.Value, real!);
            if (ReadInteger(false, out string? number)) return new Value(Int, Access.Value, number!);
            if (Current.Text.StartsWith('"')) return new Value(Text, Access.Value, ReadTextLiteral());
            if (Current.Text is "Some" or "None" or "Ok" or "Err")
                return TaggedConstructor(returned);
            if (Take("spawn")) return ReadLocalSpawn(awaitOperand);
            if (Take("match")) return ReadMatchExpression(returned);
            if (AtLambda(tokens, index)) return ReadLambda();
            if (Take("if")) return ReadConditionalValue(returned: returned);
            if (Current.Text is "ifnot" or "unless" && tokens[index + 1].Text is not ("." or "," or ")" or ";"))
            {
                index++;
                return ReadConditionalValue(negated: true, returned: returned);
            }
            if (Current.Text is "ActorTargets" or "ActorSlot" && TryReadTargetType(out NominalType targetType)) return TargetFactory(targetType);
            if (Take("emit"))
            {
                if (!InStageActor || inStateGuard || !method!.Suspend)
                    throw Error("ACTOR", "emit requires a suspended streaming actor receive outside a state guard");
                NominalType outputType = localActors[method.ActorKey!].StageOutput!;
                string args = Arguments([new Parameter("payload", outputType, outputType.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake)]);
                return new Value(new NominalType("Future", Void), Access.Owned, $"{CurrentActorMail().Code}.Emit<{TypeCode(outputType)}>({args})");
            }
            // `task.can_admit(...)` names the library that `import task from std.task;` binds.
            if (tokens[index + 1].Text != "." && Take("task")) return ReadSourceTask();
            if (Current.Text == "Future" && tokens[index + 1].Text == "." && !currentScope.Imports.ContainsKey("Future")) return FutureFunction();
            if (Take("Channel"))
            {
                if (inStateGuard || method!.ActorKey is not null)
                    throw Error("EFFECT", "source channel creation requires root capability");
                // `Channel<T>.bounded(n)` and `Channel.new<T>(n)` are the same.
                bool made = Take(".");
                if (made) Expect("new");
                Expect("<"); NominalType payload = ReadType(); ValidateType(payload); Expect(">");
                if (!made) { Expect("."); Expect("bounded"); }
                string capacity = Arguments([new Parameter("capacity", Int, ParameterMode.Value)]);
                return new Value(new NominalType("Channel", payload), Access.Value,
                    $"SourceHttpEnvironment.CreateChannel<{TypeCode(payload)}>({capacity})");
            }
            if (Take("SelectPlan")) return ReadSelectPlan();
            if (Take("String") || Take("string"))
            {
                Expect("."); Expect("from_codepoints");
                string scalars = Arguments([new Parameter("scalars", new NominalType("Array", Int), ParameterMode.Borrow)]);
                return new Value(new NominalType("Result", Text, ErrorValue), Access.Owned,
                    $"GuestUnicode.FromCodepoints({scalars})", Writable: true);
            }
            if (Take("Bytes")) return BytesConstructor();
            if (Take("network")) return NetworkOperation();
            if (Take("Tuple"))
            {
                Expect("."); Expect("of"); Expect("(");
                return TupleConstructor();
            }
            if (Current.Text == "tuple" && !currentScope.Imports.ContainsKey("tuple") &&
                !functions.ContainsKey(currentScope.Canonical("tuple")))
            {
                index++;
                Expect("(");
                return TupleConstructor();
            }
            if (Current.Text == "[" || Take("Array"))
            {
                string closing = Take("[") ? "]" : ")";
                if (closing == ")") { Expect("."); Expect("of"); Expect("("); }
                var elements = new List<string>();
                NominalType? elementType = expectedExpression is { Array: true } arrayType ? arrayType.Argument : null;
                if (!Take(closing))
                {
                    do
                    {
                        Value element = Expression(expected: elementType);
                        elementType ??= element.Type;
                        element = CheckArgument(element, elementType,
                            elementType.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
                        elements.Add(element.Code);
                    } while (Take(","));
                    Expect(closing);
                }
                if (elementType is null) throw Error("TYPE", "an empty array needs an element type");
                var type = new NominalType(expectedExpression is { Array: true } ? expectedExpression.Name : "Array", elementType);
                return new Value(type, Access.Owned,
                    $"{TypeCode(type)}.Of({string.Join(", ", elements)})", Writable: true);
            }
            if (Current.Text == "InvertedArray" && tokens[index + 1].Text == "<") return StoreWithCapacity();
            if (Take("new"))
            {
                NominalType type = ReadType();
                ValidateType(type);
                if (borrowObserver is { } observer && !ReportTypeSupported(type))
                    observer.Unavailable("constructor type outside the ownership report profile");
                if (type == ErrorValue || IsErrorClass(type)) return NewError(type);
                if (type.Array || type.Inverted)
                {
                    Expect("("); Expect(")");
                    return new Value(type, Access.Owned, $"new {TypeCode(type)}()", Writable: true);
                }
                string name = type.Name;
                if (!classes.TryGetValue(name, out Class? owner))
                    throw Error("TYPE", "unknown constructor " + name);
                if (owner.Struct) throw Error("STRUCT", $"{PlainName(name)} is a struct; build it with {PlainName(name)}{{field: value}}");
                IReadOnlyList<Parameter> parameters;
                CallLabelKind labels;
                if (owner.Constructors.Count == 0)
                {
                    parameters = owner.Fields.Where(field => field.Default is null)
                        .Select(field => new Parameter(field.Name, field.Type,
                            field.Type.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake)).ToArray();
                    labels = CallLabelKind.Declaration;
                }
                else
                {
                    int arity = CallArity();
                    Method? constructor = owner.Constructors.Find(candidate => candidate.Parameters.Count == arity);
                    if (constructor is null) throw Error("CALL", "no matching constructor arity");
                    if (!constructor.Public && owner.Unit != currentScope.Unit.Identity)
                        throw Error("VISIBILITY", "private constructor");
                    parameters = constructor.Parameters;
                    labels = constructor.Suspend || constructor.Routine || parksForOutput.Contains(constructor)
                        ? CallLabelKind.None : CallLabelKind.Ordinal;
                }
                string arguments = Arguments(parameters, labels: labels);
                return new Value(new NominalType(name), Access.Owned, $"new {TypeIdentifier(name)}({arguments})", Writable: true,
                    ReportOwner: borrowObserver?.InitializeTemporary(type, Current.Offset) ?? 0);
            }
            if (Take("self"))
            {
                if (inActorTask) throw Error("STATE", "a task cannot use `self` or the state of its actor; take what it needs into a `val` before it starts");
                if (method!.ActorKey is not null)
                    return new Value(ActorSelf, Access.Borrow, CurrentActorMail().Code);
                if (IsExtension(method)) return BindingPlace(Lookup("self"));
                if (method.Owner is null || method.Static)
                    throw Error("RECEIVER", "self requires an instance method");
                return new Value(new NominalType(method.Owner), Access.Borrow, "this", selfBinding,
                    method.MutableReceiver);
            }
            if (AtPairFactory) return PairFactory();
            string identifier = QualifierOrName();
            if (Current.Text == "{" && !scopes.Any(scope => scope.ContainsKey(identifier)) && classes.ContainsKey(currentScope.Canonical(identifier)))
                return StructLiteral(currentScope.Canonical(identifier));
            if (Current.Text == "(" && scopes.Any(scope => scope.TryGetValue(identifier, out Binding? local) && local.Type.Callable))
                return BindingPlace(Lookup(identifier));
            if (Current.Text is "." or "<" && !scopes.Any(scope => scope.ContainsKey(identifier)) &&
                (FindEnum(identifier) ?? GenericEnumToBuild(currentScope.Canonical(identifier))) is { } declaredEnum && Current.Text == ".")
                return EnumLiteral(declaredEnum, returned: returned);
            if (identifier == "http" && Current.Text == "." && !currentScope.Imports.ContainsKey(identifier))
                return HttpIntrinsic();
            if (identifier == "sleep" && Current.Text == "(" && !functions.ContainsKey(currentScope.Canonical("sleep")) &&
                !currentScope.Imports.ContainsKey(identifier) && !(method!.ActorKey is { } own && ActorHelpers(own).ContainsKey("sleep")))
            {
                if (inStateGuard) throw Error("STATE", "a state guard cannot suspend");
                if (!method.Suspend || method.ActorKey is not null && !InMailActor) throw Error("EFFECT", "sleep requires a suspending callable");
                // `sleep(20ms)`, or a number of milliseconds.
                string delay;
                Token amount = tokens[index + 1], unit = tokens[index + 2];
                if (amount.Text is [>= '0' and <= '9', ..] && (amount.Text[^1] == 's' ||
                    unit.Text is "ms" or "s" && unit.Offset == amount.Offset + amount.Text.Length))
                {
                    Expect("(");
                    delay = ReadDuration().ToString(CultureInfo.InvariantCulture) + "L";
                    Expect(")");
                }
                else delay = Arguments([new Parameter("milliseconds", Int, ParameterMode.Value)]);
                return new Value(ResponseFuture, Access.Owned, $"SourceHttpEnvironment.SleepAsync({delay})",
                    IndependentScalarTimer: true, ReportOwner: borrowObserver?.InitializeTemporary(ResponseFuture, Current.Offset) ?? 0);
            }
            if (AtThreadOperation(identifier)) return ThreadOperation();
            if (AtHostOperation(identifier)) return HostOperationCall(identifier);
            if (identifier == "process" && Current.Text == "." && !currentScope.Imports.ContainsKey(identifier))
            {
                if (inStateGuard) throw Error("EFFECT", "process operation cannot enter a state guard");
                Expect(".");
                string operation = Name();
                if (operation == "sleep_async")
                {
                    if (!method!.Suspend || method.ActorKey is not null && !InMailActor)
                        throw Error("EFFECT", "process timer requires a source task");
                    string delay = Arguments([new Parameter("milliseconds", Int, ParameterMode.Value)]);
                    return new Value(ResponseFuture, Access.Owned, $"SourceHttpEnvironment.SleepAsync({delay})",
                        IndependentScalarTimer: true,
                        ReportOwner: borrowObserver?.InitializeTemporary(ResponseFuture, Current.Offset) ?? 0);
                }
                if (operation == "arg")
                {
                    string at = Arguments([new Parameter("index", Int, ParameterMode.Value)]);
                    return new Value(Text, Access.Value, $"Ores.Net.Runtime.Http.SourceProcessLaunch.Argument({at})");
                }
                Expect("("); Expect(")");
                return operation switch
                {
                    "args_count" => new Value(Int, Access.Value, "Ores.Net.Runtime.Http.SourceProcessLaunch.ArgumentCount"),
                    "unique_id" => new Value(Text, Access.Value, method!.ActorKey is not null
                        ? CurrentActorMail().Code + ".UniqueId()" : "Guid.NewGuid().ToString(\"D\")"),
                    "monotonic_ns" => new Value(Int, Access.Value, "GuestText.MonotonicNs()"),
                    "unix_ms" => new Value(Int, Access.Value, "DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()"),
                    _ => throw Error("EFFECT", "unsupported process operation " + operation)
                };
            }
            if (identifier == "Integer" && Current.Text == "." && tokens[index + 1].Text is "div_trunc" or "rem" or "mod" &&
                !currentScope.Imports.ContainsKey(identifier) && !classes.ContainsKey(currentScope.Canonical(identifier)))
            {
                Expect(".");
                string operation = Name() switch { "div_trunc" => "DivTrunc", "rem" => "Rem", _ => "Mod" };
                Expect("(");
                Value dividend = Expression();
                RequireType(dividend, Int);
                Expect(",");
                Value divisor = Expression();
                RequireType(divisor, Int);
                Expect(")");
                return new Value(Int, Access.Value,
                    $"Ores.Net.Runtime.StrictSigned64Arithmetic.{operation}({dividend.Code}, {divisor.Code})");
            }
            if (identifier == "to_string" && !currentScope.Imports.ContainsKey(identifier) &&
                !functions.ContainsKey(currentScope.Canonical(identifier)))
            {
                Expect("(");
                Value scalar = Expression();
                if (!scalar.Type.Scalar) throw Error("TYPE", "to_string requires a scalar value");
                Expect(")");
                return new Value(Text, Access.Value, TextCode(scalar));
            }
            if (identifier == "stdio" && Current.Text == "." && !currentScope.Imports.ContainsKey(identifier))
            {
                if (inStateGuard) throw Error("EFFECT", "stdio cannot enter a state guard");
                Expect(".");
                string operation = Name();
                if (operation == "in") { Expect("."); Expect("stream"); return StdinStream(); }
                bool directEndpoint = operation is "out" or "err" or "meta";
                if (directEndpoint) { Expect("."); Expect("write_line"); }
                else if (operation is not ("print" or "println" or "log"))
                    throw Error("EFFECT", "unsupported stdio display operation " + operation);
                Expect("(");
                Value value = Expression();
                if (!value.Type.Scalar || directEndpoint && value.Type != Text)
                    throw Error("TYPE", "stdio display argument does not match its value type");
                Expect(")");
                if (operation == "print")
                {
                    if (UsesSourceRuntime) throw Error("EFFECT", "stdio.print is not available in a program that uses the source runtime");
                    return new Value(Void, Access.Value,
                        $"GuestText.PrintPart({TextCode(value)})");
                }
                if (!UsesSourceRuntime) return new Value(Void, Access.Value, $"GuestText.Print({(value.Type == Double ? TextCode(value) : value.Code)})");
                if (!parksForOutput.Contains(method!) || HasActiveLocalLoans || HasCallLoans)
                    throw Error("EFFECT", "stdout parking requires an admitted continuation without live loans");
                string mail = ContextMailCode();
                string formatted = TextCode(value);
                if (operation is "err" or "meta")
                {
                    if (method!.ActorKey is not null && !InMailActor) throw Error("EFFECT", "process diagnostic output requires the source root");
                    return new Value(Void, Access.Value, OutputAwait($"SourceHttpEnvironment.ErrorLineAsync({formatted})", "null"));
                }
                return new Value(Void, Access.Value, OutputAwait($"SourceHttpEnvironment.PrintAsync({formatted}, {mail})", mail));
            }
            if (currentScope.Imports.TryGetValue(identifier, out ResolvedSourceImport? imported) &&
                !(currentScope.SiblingModules.Contains(identifier) && scopes.Any(names => names.ContainsKey(identifier))))
            {
                if (IsStreamModule(imported.TargetIdentity))
                {
                    Expect(".");
                    return StreamModuleCall(imported.TargetIdentity, Name());
                }
                if (imported.TargetIdentity == HttpClientModule)
                {
                    Expect(".");
                    return HttpClientModuleCall(Name());
                }
                if (AtProcessMember(imported, index))
                {
                    Expect(".");
                    return ProcessModuleCall(imported.TargetIdentity, Name());
                }
                SourceScope targetScope = sourceByIdentity[imported.TargetIdentity];
                string member = imported.Import.ExportedName ?? imported.Import.Name;
                if (imported.Import.Qualifies)
                {
                    Expect(".");
                    member = MemberName();
                }
                if ((enums.GetValueOrDefault(targetScope.Canonical(member)) ?? GenericEnumToBuild(targetScope.Canonical(member))) is { } importedEnum &&
                    Current.Text == ".")
                    return EnumLiteral(importedEnum, returned: returned);
                if (Current.Text == "{" && classes.ContainsKey(targetScope.Canonical(member))) return StructLiteral(targetScope.Canonical(member));
                if (Current.Text == "." && classes.TryGetValue(targetScope.Canonical(member), out Class? importedClass))
                {
                    if (!importedClass.Public) throw Error("VISIBILITY", "private imported class");
                    Expect(".");
                    return StaticCall(importedClass, Name());
                }
                Method? importedFunction;
                if (templates.TryGetValue(targetScope.Canonical(member), out Template? importedTemplate) && importedTemplate.Kind == TemplateKind.Function)
                    importedFunction = InstantiateFunction(targetScope.Canonical(member), importedTemplate);
                else if (!functions.TryGetValue(targetScope.Canonical(member), out importedFunction) && imported.Import.Qualifies)
                    functions.TryGetValue(targetScope.Canonical(ExtensionPrefix + member), out importedFunction);
                if (importedFunction is null || !importedFunction.Public)
                    throw Error("VISIBILITY", $"{(importedFunction is null ? "E_UNBOUND" : "E_PRIVATE")}: unknown or private imported function {member}");
                if (Current.Text != "(") return FunctionReference(importedFunction);
                return Call(importedFunction, "NominalProgram.", null);
            }
            if (Current.Text == "." && classes.TryGetValue(currentScope.Canonical(identifier), out Class? staticOwner))
            {
                Expect(".");
                return StaticCall(staticOwner, Name());
            }
            bool isLocal = scopes.Any(scope => scope.ContainsKey(identifier));
            if (!isLocal && templates.TryGetValue(currentScope.Canonical(identifier), out Template? generic) && generic.Kind == TemplateKind.Function)
            {
                Method instance = InstantiateFunction(currentScope.Canonical(identifier), generic);
                return Current.Text == "(" ? Call(instance, "NominalProgram.", null) : FunctionReference(instance);
            }
            if (!isLocal && Current.Text != "(" && functions.TryGetValue(currentScope.Canonical(identifier), out Method? named))
                return FunctionReference(named);
            if (Current.Text == "(" && functions.TryGetValue(currentScope.Canonical(identifier), out Method? target))
                return target.NamedLifetime is not null ? CallLifetimeProjection(target) : Call(target, "NominalProgram.", null);
            if (Current.Text == "(" && InLocalActor && localActors[method!.ActorKey!].Helpers.TryGetValue(identifier, out Method? localHelper))
                return CallLocalActorHelper(localHelper);
            if (!isLocal && Current.Text == "(" && OnlyAnExtension(identifier))
                throw Error("NAME", $"E_UNBOUND: {identifier} is an extension; call it on a value, like `value.{identifier}(...)`");
            return BindingPlace(Lookup(identifier));
        }

        private static Value BindingPlace(Binding binding) => new(binding.Type,
            binding.Type.Copy ? Access.Value : binding.Owns ? Access.Place : Access.Borrow,
            binding.Code, binding, binding.Writable, binding.Mutable, ResponseFuture: binding.ResponseFuture);

        private Value StaticCall(Class owner, string member)
        {
            if (GenericMethod(owner, member, isStatic: true) is { } generic) return Call(generic, TypeIdentifier(owner.Name) + ".", null);
            int arity = CallArity();
            if (!owner.Methods.TryGetValue(member, out List<Method>? overloads))
                throw Error("CALL", "unknown static method " + member);
            Method? target = overloads.Find(candidate => candidate.Static && candidate.Parameters.Count == arity);
            if (target is null || !target.Public && !MayUsePrivate(owner))
                throw Error("VISIBILITY", "no visible static method " + member);
            return Call(target, TypeIdentifier(owner.Name) + ".", null);
        }

        private Value TaggedConstructor(bool returned)
        {
            string variant = Current.Text;
            index++;
            NominalType type = expectedExpression ??
                throw Error("TYPE", "tagged constructor requires an expected Option or Result type");
            if (variant == "None" && type.Option)
            {
                if (Take("(")) Expect(")");
                return new Value(type, Access.Owned, $"{TypeCode(type)}.None()", Writable: true);
            }
            NominalType? payload = variant switch
            {
                "Some" when type.Option => type.Argument,
                "Ok" when type.Result => type.Argument,
                "Err" when type.Result => type.Error,
                _ => null
            };
            if (payload is null) throw Error("TYPE", $"constructor {variant} does not match expected tagged type");
            if (returned) returnedAt = index + 1;
            string arguments = Arguments([new Parameter("payload", payload,
                payload.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake)]);
            return new Value(type, Access.Owned, $"{TypeCode(type)}.{variant}({arguments})", Writable: true);
        }

        private Value Postfix(Value receiver)
        {
            while (Current.Text is "." or "[" || Current.Text == "(" && receiver.Type.Callable)
            {
                receiver = WaitForCall(receiver);
                if (Current.Text == "(")
                {
                    receiver = CallFunctionValue(receiver);
                    continue;
                }
                if (borrowObserver is { } observer && (receiver.ReportOwner != 0 || !ReportTypeSupported(receiver.Type)))
                    observer.Unavailable("projection from a temporary or aggregate requires its typed place graph");
                if (Take("["))
                {
                    if (!receiver.Type.Array && !receiver.Type.Tuple && !receiver.Type.Inverted)
                        throw Error("TYPE", "checked projection requires Array or homogeneous Tuple");
                    Value indexValue = Expression(expected: Int);
                    RequireType(indexValue, Int);
                    Expect("]");
                    if (receiver.Type.Tuple)
                    {
                        EnsureReadable(receiver);
                        receiver = new Value(receiver.Type.Argument!, Access.Value,
                            $"{receiver.Code}.Get({indexValue.Code})");
                    }
                    else if (receiver.Type.Inverted) receiver = RowAt(receiver, indexValue.Code, projection: true);
                    else receiver = ArrayRead(receiver, indexValue.Code, projection: true) with { Element = (receiver, indexValue.Code) };
                    continue;
                }
                Expect(".");
                string member;
                if (Take("set")) member = "set";
                else member = Name();
                if (Current.Text == "(" && FindExtension(receiver.Type, member) is { } extension)
                {
                    receiver = CallExtension(extension, receiver);
                    continue;
                }
                if (Current.Text != "(" && FindExtension(receiver.Type, member) is not null)
                    throw Error("EXTENSION", $"E_UNSUPPORTED: {member} is an extension, which can only be called");
                if (receiver.Type.EnumCase)
                {
                    receiver = EnumCaseMember(receiver, member);
                    continue;
                }
                if (IsTargetNativeType(receiver.Type))
                {
                    receiver = TargetMember(receiver, member);
                    continue;
                }
                if (protocolParts.ContainsKey(receiver.Type.Name) && !InProtocolCode)
                {
                    receiver = ProtocolMember(receiver, member);
                    continue;
                }
                if (IsThread(receiver.Type))
                {
                    receiver = ThreadMember(receiver, member);
                    continue;
                }
                if (IsLocalActorNativeType(receiver.Type))
                {
                    receiver = LocalActorMember(receiver, member);
                    continue;
                }
                if (IsStreamType(receiver.Type))
                {
                    receiver = StreamMember(receiver, member);
                    continue;
                }
                if (receiver.Type == BytesType)
                {
                    receiver = BytesMember(receiver, member);
                    continue;
                }
                if (IsNioType(receiver.Type))
                {
                    receiver = NioMember(receiver, member);
                    continue;
                }
                if (receiver.Type.Channel)
                {
                    receiver = ChannelMember(receiver, member);
                    continue;
                }
                if (IsHttpClientType(receiver.Type))
                {
                    receiver = HttpClientMember(receiver, member);
                    continue;
                }
                if (IsProcessNativeType(receiver.Type))
                {
                    receiver = ProcessNativeMember(receiver, member);
                    continue;
                }
                if (IsHttpNativeType(receiver.Type))
                {
                    receiver = HttpMember(receiver, member);
                    continue;
                }
                if (receiver.Type.Array)
                {
                    receiver = ArrayMember(receiver, member);
                    continue;
                }
                if (receiver.Type.Inverted)
                {
                    receiver = StoreMember(receiver, member);
                    continue;
                }
                if (receiver.Type.Scalar && member == "to_string")
                {
                    EnsureReadable(receiver);
                    Expect("("); Expect(")");
                    receiver = new Value(Text, Access.Value, TextCode(receiver));
                    continue;
                }
                if (receiver.Type == Text)
                {
                    receiver = StringMember(receiver, member);
                    continue;
                }
                if (receiver.Type.Option || receiver.Type.Result)
                {
                    receiver = TaggedMember(receiver, member);
                    continue;
                }
                if (receiver.Type == ErrorValue || receiver.Type == IoErrorValue || IsErrorClass(receiver.Type))
                {
                    receiver = ErrorMember(receiver, member);
                    continue;
                }
                if (receiver.Type.Shared || !classes.TryGetValue(receiver.Type.Name, out Class? owner))
                    throw Error("RECEIVER", "receiver is not an accessible nominal class");
                bool sameOwner = MayUsePrivate(owner);
                string code = receiver.Code + ".";
                if (GenericMethod(owner, member, isStatic: false) is { } generic)
                {
                    if (generic.MutableReceiver) EnsureWritable(receiver);
                    else EnsureReadable(receiver);
                    receiver = Call(generic, code, receiver);
                    continue;
                }
                if (Current.Text == "(" && MethodsNamed(owner, member) is { } overloads)
                {
                    int arity = CallArity();
                    Method? target = overloads.Find(candidate => !candidate.Static && candidate.Parameters.Count == arity);
                    if (target is null) throw Error("CALL", "no matching method arity for " + member);
                    if (!target.Public && !sameOwner) throw Error("VISIBILITY", "private method " + member);
                    if (target.MutableReceiver) EnsureWritable(receiver);
                    else EnsureReadable(receiver);
                    if (owner.RowOf is not null) RequireRowReceiver(target);
                    // Two parents may both declare the method, so name the one that is called.
                    if (owner.Interface && target.Owner != owner.Name) code = $"(({TypeIdentifier(target.Owner!)}){receiver.Code}).";
                    receiver = Call(target, code, receiver);
                    continue;
                }
                if (owner.RowOf is not null)
                {
                    receiver = RowMember(receiver, member);
                    continue;
                }
                Field? field = owner.Fields.Find(field => field.Name == member);
                if (field is null || !field.Public && !MayUseField(owner))
                    throw Error("VISIBILITY", "unknown or private field " + member);
                if (InLocalActorInit && !parsingAssignmentTarget && receiver.Binding?.Type.Name == localActors[method!.ActorKey!].State?.Name &&
                    receiver.Path.Length == 0 && (field.Default is "default!" or "null!") && !localActorInitialized.Contains(member))
                    throw Error("INIT", "actor state field read before initialization: " + member);
                if (InMailActor && field.Type.Targets && !parsingAssignmentTarget)
                    throw Error("SEALED", "actor targets are used only through self." + member + ".broadcast");
                if (method!.Constructor && receiver.Binding == selfBinding && receiver.Path.Length == 0 &&
                    !initializingField && !initializedFields.Contains(member))
                    throw Error("INIT", "field read before initialization: " + member);
                if (owner.NativeState && field.Type.Option && !parsingAssignmentTarget)
                {
                    EnsureReadable(receiver);
                    receiver = new Value(field.Type, Access.Owned, code + FieldIdentifier(member), Writable: true);
                    continue;
                }
                receiver = new Value(field.Type, field.Type.Scalar ? Access.Value : Access.Borrow,
                    code + FieldIdentifier(member), receiver.Binding,
                    receiver.Writable && field.Writable, receiver.Writable && field.Rebind,
                    receiver.Path + "." + field.Name,
                    MoveCode: field.Type.Owned && receiver.Path.Length == 0 &&
                        (receiver.Binding is { Owns: true } || inStateGuard && receiver.Binding is { Writable: true })
                            ? $"OwnedMove.Take(ref {code}{FieldIdentifier(member)})" : TakeOwnField(receiver, field, code + FieldIdentifier(member)),
                    ReturnedReadBorrow: receiver.ReturnedReadBorrow,
                    ReadonlyIntermediate: field.Rebind && receiver.Path.Length != 0 && !receiver.Writable &&
                        receiver.Binding is { Writable: true });
            }
            return receiver;
        }

        private int CallArity() => Slices(tokens, index).Count;

        private Value ArrayRead(Value receiver, string indexCode, bool projection)
        {
            NominalType element = receiver.Type.Argument!;
            EnsureReadable(receiver);
            return new Value(element, element.Copy ? Access.Value : Access.Borrow,
                $"{receiver.Code}.Get({indexCode})", receiver.Binding,
                !element.Scalar && projection && receiver.Writable, Path: receiver.Path + "[]",
                ReturnedReadBorrow: receiver.ReturnedReadBorrow);
        }

        private Value ArrayMember(Value receiver, string member)
        {
            switch (member)
            {
                case "size" when receiver.Type.Name == "Array":
                case "length" when receiver.Type.Name == "List":
                    EnsureReadable(receiver);
                    return new Value(Int, Access.Value, receiver.Code + ".Size");
                case "get":
                    return ArrayRead(receiver, Arguments([new Parameter("index", Int, ParameterMode.Value)],
                        receiver), projection: false);
                case "get_copy":
                    if (!receiver.Type.Argument!.Copy)
                        throw Error("COPY", "get_copy requires a Copy element");
                    EnsureReadable(receiver);
                    string at = Arguments([new Parameter("index", Int, ParameterMode.Value)], receiver);
                    return new Value(new NominalType("Option", receiver.Type.Argument), Access.Owned,
                        $"{receiver.Code}.GetCopy({at})", Writable: true);
                case "add" when receiver.Type.Name == "Array":
                case "push" when receiver.Type.Name == "List":
                    EnsureWritable(receiver);
                    NominalType element = receiver.Type.Argument!;
                    string added = Arguments([new Parameter("value", element,
                        element.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake)], receiver, mutableReceiver: !element.Copy);
                    return new Value(Void, Access.Value, $"{receiver.Code}.Add({added})");
                case "set":
                    EnsureWritable(receiver);
                    NominalType replacedType = receiver.Type.Argument!;
                    string replaced = Arguments([new Parameter("index", Int, ParameterMode.Value),
                        new Parameter("value", replacedType,
                            replacedType.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake)], receiver, mutableReceiver: !replacedType.Copy);
                    return new Value(Void, Access.Value, replacedType == BytesType
                        ? $"GuestBytes.ReplaceElement({receiver.Code}, {replaced})" : $"{receiver.Code}.Set({replaced})");
                case "pop":
                    EnsureWritable(receiver);
                    Expect("("); Expect(")");
                    return new Value(new NominalType("Option", receiver.Type.Argument), Access.Owned,
                        receiver.Code + ".Pop()", Writable: true);
                default:
                    throw Error("ARRAY", $"unsupported checked {receiver.Type.Name} operation {member}");
            }
        }

        private Value StringMember(Value receiver, string member)
        {
            EnsureReadable(receiver);
            switch (member)
            {
                case "length":
                    return new Value(Int, Access.Value, $"GuestText.Length({receiver.Code})");
                case "codepoints":
                    Expect("("); Expect(")");
                    return new Value(new NominalType("Array", Int), Access.Owned,
                        $"GuestText.Codepoints({receiver.Code})", Writable: true);
                case "starts_with":
                    string prefix = Arguments([new Parameter("prefix", Text, ParameterMode.Value)]);
                    return new Value(Bool, Access.Value,
                        $"{receiver.Code}.StartsWith({prefix}, StringComparison.Ordinal)");
                case "replace_literal":
                    string replacement = Arguments([new Parameter("from", Text, ParameterMode.Value),
                        new Parameter("to", Text, ParameterMode.Value)]);
                    return new Value(Text, Access.Value,
                        $"{receiver.Code}.Replace({replacement}, StringComparison.Ordinal)");
                case "contains_literal":
                    string part = Arguments([new Parameter("part", Text, ParameterMode.Value)]);
                    return new Value(Bool, Access.Value, $"{receiver.Code}.Contains({part}, StringComparison.Ordinal)");
                case "split_literal":
                    string separator = Arguments([new Parameter("separator", Text, ParameterMode.Value)]);
                    return new Value(new NominalType("Array", Text), Access.Owned,
                        $"GuestText.SplitLiteral({receiver.Code}, {separator})", Writable: true);
                default:
                    throw Error("TEXT", "unsupported checked String operation " + member);
            }
        }

        private Value TaggedMember(Value receiver, string member)
        {
            if (member == "unwrap_or" && receiver.Type.Option && receiver.Type.Argument!.Scalar)
            {
                NominalType payload = receiver.Type.Argument;
                string fallback = Arguments([new Parameter("fallback", payload, ParameterMode.Value)]);
                // The payload is copied, so this reads the option and leaves it in place.
                if (receiver.Binding is { Live: false }) throw Error("MOVED", "the fallback moved the option it is for");
                EnsureReadable(receiver);
                return new Value(payload, Access.Value, $"{receiver.Code}.UnwrapOr({fallback})");
            }
            if (SharedMembers.Contains(member)) return SharedMember(receiver, member);
            Expect("("); Expect(")");
            string query = member switch
            {
                "is_none" when receiver.Type.Option => "IsNone",
                "is_some" when receiver.Type.Option => "IsSome",
                "is_err" when receiver.Type.Result => "IsErr",
                "is_ok" when receiver.Type.Result => "IsOk",
                _ => ""
            };
            if (query.Length != 0)
            {
                if (receiver.Binding is null && MustUse(receiver.Type) is { } unused) throw Unused(unused);
                EnsureReadable(receiver);
                return new Value(Bool, Access.Value, receiver.Code + "." + query + "()");
            }
            if (member == "unwrap_err" && receiver.Type.Result)
            {
                receiver = ConsumeIntrinsicReceiver(receiver);
                NominalType failure = receiver.Type.Error!;
                return new Value(failure, failure.Copy ? Access.Value : Access.Owned,
                    receiver.Code + ".UnwrapErr()", Writable: failure.Owned && !failure.Shared);
            }
            if (member != "unwrap")
                throw Error("TAGGED", "unsupported checked tagged operation " + member);
            receiver = ConsumeIntrinsicReceiver(receiver);
            NominalType result = receiver.Type.Argument!;
            return new Value(result, result.Copy ? Access.Value : Access.Owned,
                receiver.Code + ".Unwrap()", Writable: result.Owned && !result.Shared);
        }

        private string CallableCode(Method declaration) => FunctionIdentifier(declaration.Owner is null
            ? sourceByIdentity[declaration.Unit].Canonical(declaration.Name) : declaration.Name);

        private Value Call(Method target, string receiver, Value? receiverValue)
        {
            if (target.FieldLoan is { } fieldLoan)
                return CallReturnedFieldLoan(target, fieldLoan, receiverValue);
            if (target.NamedLifetime is not null)
                throw Error("LIFETIME", "named borrow result requires an immediate immutable int field read");
            ValidateType(target.Result, allowVoid: true);
            if (borrowObserver is { } observer && (target.Owner is not null || target.ActorKey is not null ||
                target.Routine || target.Result.Owned || target.Parameters.Any(parameter => parameter.Mode == ParameterMode.MutBorrow)))
                observer.Unavailable("call graph outside the reported synchronous or owned-suspending scalar result profile");
            if (target.Suspend && target.Owner is not null) RequireSendableArguments(target);
            List<string>? stageArguments = InStageActor && target.Suspend ? [] : null;
            bool parking = parksForOutput.Contains(target);
            CallLabelKind labels = target.ActorKey is not null || target.Suspend || target.Routine || parking
                ? CallLabelKind.None
                : target.Owner is { } declaring && classes[declaring].Interface
                    ? CallLabelKind.Declaration : CallLabelKind.Ordinal;
            var rows = new List<int>();
            bool extension = receiverValue is not null && IsExtension(target);
            IReadOnlyList<Parameter> formals = extension ? [.. target.Parameters.Skip(1)] : target.Parameters;
            if (extension && receiverValue!.Type.Row) RowFormal(target.Parameters[0], rows, 0);
            if (extension) borrowObserver?.Unavailable("extension call outside the reported call graph");
            string arguments = Arguments(formals, out bool scopedLoan,
                extension && !receiverValue!.Type.Owned ? null : receiverValue,
                target.MutableReceiver || extension && target.Parameters[0].Mode == ParameterMode.MutBorrow, stageArguments,
                retainsTemporaryLoan: target.Suspend || parking, requireReceiverProof: true, labels: labels, rows: rows,
                offset: target.Parameters.Count - formals.Count);
            if (extension)
            {
                arguments = receiverValue!.Code + (arguments.Length == 0 ? "" : ", " + arguments);
                stageArguments?.Insert(0, receiverValue.Code);
            }
            if (rows.Count != 0) UseRowVariant(target, rows);
            // Arguments() records these loans as ended, but a suspending callee
            // holds them while the caller is parked. Do not export a graph that
            // hides a loan which is live at that suspension.
            if (scopedLoan && (target.Suspend || parking))
                borrowObserver?.Unavailable("loan retained by a suspending callee outside the reported ownership profile");
            string mail = parking ? ContextMailCode() : "null";
            if (parking)
            {
                if (inStateGuard || HasActiveLocalLoans || HasCallLoans ||
                    !parksForOutput.Contains(method!))
                    throw Error("EFFECT", "transitive stdout parking requires a checked caller continuation");
                arguments += (arguments.Length == 0 ? "" : ", ") + mail;
            }
            // Cancelling an actor await can retire its observer before the underlying
            // helper task ends. An immediate await alone cannot pin an actor loan.
            if (target.Suspend && scopedLoan && method!.ActorKey is not null && !InStageActor)
                throw Error("BORROW", "suspending actor call requires transferred or copied inputs");
            if (rows.Count == 0) UseMember(target);
            string code = receiver + CallableCode(target) + "(" + arguments + ")";
            if (stageArguments is not null)
            {
                if (target.Result.Void || target.Owner is not null || parking || inStateGuard || HasActiveLocalLoans || HasCallLoans ||
                    scopedLoan || target.Parameters.Any(parameter => parameter.Transfer is null &&
                        parameter.Mode is ParameterMode.Borrow or ParameterMode.MutBorrow))
                    throw Error("EFFECT", "stage suspended function requires transferred or copied arguments and a typed result");
                string context = CurrentActorMail().Code;
                if (stageArguments.Count == 0) code = $"{context}.StartOperation(() => {code})";
                else if (stageArguments.Count == 1)
                    code = $"{context}.StartOperation({stageArguments[0]}, static value => {receiver}{CallableCode(target)}(value))";
                else
                {
                    string captures = "(" + string.Join(", ", stageArguments) + ")";
                    string bound = string.Join(", ", Enumerable.Range(1, stageArguments.Count).Select(i => $"args.Item{i}"));
                    code = $"{context}.StartOperation({captures}, static args => {receiver}{CallableCode(target)}({bound}))";
                }
            }
            if (parking && !target.Suspend)
            {
                code = OutputAwait(code, mail);
                if (!target.Result.Void) code = "(" + code + ")";
            }
            startsTasks |= ContainsFuture(target.Result);
            NominalType result = target.Suspend ? new NominalType("Future", target.Result) : target.Result;
            if (target.Suspend && !target.Result.Void) code = FutureExpression(target.Result, code);
            return new Value(result, result.Owned ? Access.Owned : Access.Value, code,
                Writable: result.Owned && !result.Shared, StartedCall: target.Suspend,
                ReportOwner: target.Suspend ? borrowObserver?.InitializeTemporary(result, Current.Offset) ?? 0 : 0,
                ResponseFuture: !target.Suspend && result.Future && result.Argument == Void,
                // Argument evaluation ends the temporary loans in Arguments().
                // A suspending callee can still refer to these inputs. Direct await
                // keeps the caller parked until the callee returns.
                // A function may change what it captured, so only one task may hold it.
                RequiresImmediateAwait: target.Suspend && (scopedLoan || receiverValue is not null && ContainsFunction(receiverValue.Type) ||
                    target.Parameters.Any(parameter => ContainsFunction(parameter.Type))),
                MustAwait: LosesHandle(target));
        }

        // A suspending call that is used as a value waits here. Only `task` makes a Future
        // for other code; a call kept in a local can be awaited later.
        private Value WaitForCall(Value call)
        {
            if (!call.StartedCall || !method!.Suspend || inStateGuard || method.ActorKey is not null && !InMailActor) return call;
            evaluatedEffects++;
            return AwaitValue(call with { StartedCall = false, RequiresImmediateAwait = false, MustAwait = null });
        }

        private string FutureExpression(NominalType payload, string task) =>
            $"Ores.Net.Runtime.Http.SourceTaskReady<{TypeCode(payload)}>.FromTask({task})";

        private string Arguments(IReadOnlyList<Parameter> formal, Value? receiver = null, bool mutableReceiver = false,
            CallLabelKind labels = CallLabelKind.None) =>
            Arguments(formal, out _, receiver, mutableReceiver, labels: labels);

        private string Arguments(IReadOnlyList<Parameter> formal, out bool scopedLoan,
            Value? receiver = null, bool mutableReceiver = false, List<string>? stageArguments = null,
            bool retainsTemporaryLoan = false, bool requireReceiverProof = false,
            CallLabelKind labels = CallLabelKind.None, List<int>? rows = null, int offset = 0)
        {
            bool spawning = spawnArguments;
            spawnArguments = false;
            Expect("(");
            // A temporary loan owns its evaluated value on this call's CLR
            // evaluation stack. No caller place aliases that owner.
            scopedLoan = receiver is { Mode: not Access.Owned };
            var actual = new List<string>();
            var supplied = new bool[formal.Count];
            bool sawNamed = false;
            var loans = new List<Loan>();
            int firstTemporary = callTemporaries.Count;
            void Borrow(Value? value, bool mutable, bool explicitArgument = false)
            {
                if (value is null) return;
                Binding? source = value.Binding;
                if (source is null)
                {
                    if (!value.Type.Owned) return;
                    if (!IsProvenBorrowTemporary(value))
                    {
                        if (explicitArgument)
                            throw Error("BORROW", "E_BORROW_AMBIGUOUS: borrowed argument requires a proven live place or owned temporary");
                        borrowObserver?.Unavailable("intrinsic receiver requires a checked lifetime graph");
                        return;
                    }
                    // A fresh managed owner has no surviving source alias.
                    // A lowered asynchronous callee retains its reference in
                    // the compiler-owned CLR state machine until physical last
                    // use, including cancellation/unwind. No external
                    // resource or caller-owned loan may use this proof.
                    if (retainsTemporaryLoan)
                        borrowObserver?.Unavailable("owned temporary retained by a managed continuation requires its task-lifetime graph");
                    source = new Binding("_call_temporary", value.Type, owns: true, mutable: false, writable: value.Writable);
                    if (borrowObserver is { } observer)
                    {
                        if (!ReportTypeSupported(value.Type))
                            observer.Unavailable("temporary owner type outside the ownership report profile");
                        observer.Bind(source, Current.Offset, value.ReportOwner);
                        callTemporaries.Add(new CallTemporary(source, 0));
                    }
                }
                if (mutable) EnsureWritable(value);
                else EnsureReadable(value);
                var loan = new Loan(source, value.Path, mutable);
                loans.Add(loan);
                callLoans.Add(loan);
                borrowObserver?.BeginLoan(loan, Current.Offset);
            }
            try
            {
                Borrow(receiver, mutableReceiver, explicitArgument: requireReceiverProof);
                if (!Take(")"))
                {
                    do
                    {
                        if (actual.Count >= formal.Count) throw Error("CALL", "too many arguments");
                        int slot = actual.Count;
                        bool named = index + 1 < tokens.Count &&
                            tokens[index + 1].Text is ":" or "=" &&
                            (char.IsAsciiLetter(Current.Text.FirstOrDefault()) || Current.Text.StartsWith('_'));
                        if (named)
                        {
                            if (labels == CallLabelKind.None)
                                throw Error("CALL", "named arguments require a checked ordinary synchronous callable");
                            string name = Name();
                            index++; // The exact ':' or '=' argument separator.
                            sawNamed = true;
                            slot = -1;
                            for (int i = 0; i < formal.Count; i++)
                                if (formal[i].Name == name) { slot = i; break; }
                            if (slot < 0) throw Error("CALL", "unknown named argument " + name);
                        }
                        else if (sawNamed)
                            throw Error("CALL", "positional argument cannot follow a named argument");
                        Parameter parameter = formal[slot].For(AtLambda(tokens, index) ? "new" : Current.Text);
                        if (parameter != formal[slot])
                            borrowObserver?.Unavailable("transfer into a formal that only borrows");
                        if (supplied[slot]) throw Error("CALL", "duplicate argument " + parameter.Name);
                        supplied[slot] = true;
                        lentLambda = parameter is { Mode: ParameterMode.Borrow, Type.Function: true } && AtLambda(tokens, index);
                        Value value = Expression(expected: parameter.Type, argumentMode: parameter.Mode);
                        if (spawning) RequireOneTask(parameter.Type);
                        foreach (Loan loan in value.LambdaLoans ?? [])
                        {
                            loans.Add(loan);
                            callLoans.Add(loan);
                        }
                        if (value.Type.Row && ElementOf(value.Type) == parameter.Type) parameter = RowFormal(parameter, rows, slot + offset);
                        if (spawning && parameter.Type.Targets && value.Binding is not null)
                            throw Error("OWNERSHIP", "a new actor keeps this list; pass it with copy! or take!: " + value.Binding.Name);
                        if (parameter is { Transfer: not null, Mode: ParameterMode.Take } && value.Mode != Access.Owned)
                            throw Error("OWNERSHIP", (parameter.AlwaysGiven ??
                                $"the body keeps parameter {parameter.Name}, so a loan is not enough") + "; pass it with take!");
                        value = CheckArgument(value, parameter.Type, parameter.Mode);
                        bool terminalTransfer = parameter.Mode == ParameterMode.TerminalExchange && value.Mode == Access.Owned;
                        if (!terminalTransfer && parameter.Mode is ParameterMode.Borrow or ParameterMode.MutBorrow or ParameterMode.TerminalExchange)
                        {
                            scopedLoan |= value.Mode != Access.Owned;
                            Borrow(value, parameter.Mode != ParameterMode.Borrow, explicitArgument: true);
                        }
                        if (value.ReportOwner != 0 &&
                            (terminalTransfer || parameter.Mode is ParameterMode.Take or ParameterMode.ImplicitTake))
                        {
                            // Caller owns already evaluated operands until the
                            // complete argument packet can be delivered.
                            callTemporaries.Add(new CallTemporary(null, value.ReportOwner));
                        }
                        // C# evaluates named actuals once in their lexical order
                        // while binding them to the statically selected formal slots.
                        if (named)
                        {
                            string labelCode = labels == CallLabelKind.Declaration
                                ? BindingIdentifier(parameter.Name) : BindingIdentifier(parameter.Name, slot + offset);
                            actual.Add(labelCode + ": " + value.Code);
                        }
                        else actual.Add(value.Code);
                    } while (Take(","));
                    Expect(")");
                }
                if (actual.Count != formal.Count) throw Error("CALL", "wrong argument count");
                stageArguments?.AddRange(actual);
                evaluatedEffects++;
                return string.Join(", ", actual);
            }
            finally
            {
                foreach (Loan loan in loans.AsEnumerable().Reverse())
                {
                    borrowObserver?.EndLoan(loan, Current.Offset);
                    callLoans.Remove(loan);
                }
                borrowObserver?.ExitCallTemporaries(callTemporaries.Skip(firstTemporary), Current.Offset);
                callTemporaries.RemoveRange(firstTemporary, callTemporaries.Count - firstTemporary);
            }
        }

        private void RequireRetainableValue(Value value)
        {
            if (value.BorrowedResponseFuture)
                throw Error("BORROW", "HTTP response future from a borrowed exchange cannot escape the call-scoped loan");
        }

        private Value ConsumeIntrinsicReceiver(Value value)
        {
            RequireRetainableValue(value);
            if (value.Mode == Access.Owned) return value;
            if (value.Mode != Access.Place || value.Binding is not { Owns: true } binding ||
                HasConflictingLoan(value, mutable: true))
                throw Error("OWNERSHIP", "consuming operation requires an unborrowed owning receiver");
            int reportOwner = borrowObserver?.Move(binding, Current.Offset) ?? 0;
            binding.Live = false;
            RecordExceptionalMove(binding, reportOwner);
            return new Value(value.Type, Access.Owned, $"OwnedMove.Take(ref {value.Code})",
                Writable: !value.Type.Shared, ReportOwner: reportOwner);
        }

        private Value CheckArgument(Value value, NominalType type, ParameterMode mode)
        {
            value = TaskReceipt(value, type);
            if (MustUse(value.Type) is not null && !MustFinish(value.Type))
                throw Error("THREAD", "E_THREAD: a created thread and its handle stay in the function that made them, which runs and joins them");
            RequireType(value, type);
            RequireRetainableValue(value);
            if (mode is ParameterMode.Take or ParameterMode.ImplicitTake && value.Mode is Access.Place or Access.Borrow && CopyableSum(value.Type))
            {
                EnsureReadable(value);
                return new Value(value.Type, Access.Owned, value.Code + ".Copy()", Writable: true);
            }
            if (mode is ParameterMode.Take or ParameterMode.ImplicitTake && value.Mode != Access.Owned)
                throw Error("OWNERSHIP", "consuming position requires a fresh value, take! or share!");
            if (mode == ParameterMode.Borrow && type.Owned)
            {
                if (value.ExplicitOwnershipTransfer)
                    throw Error("BORROW", "ownership transfer cannot initialize a readonly loan formal; declare it mut or rebind");
                if (value.Binding is null && !IsProvenBorrowTemporary(value))
                    throw Error("BORROW", "E_BORROW_AMBIGUOUS: borrowed argument requires a proven live place or independently owned temporary");
            }
            // The compiler-owned dispatch sink transfers an explicitly owned
            // exchange and also supports its existing exclusive terminal loan.
            // Ordinary mutable formals never participate in this transfer mode.
            if (mode == ParameterMode.TerminalExchange && value.Mode == Access.Owned) return value;
            if (mode is ParameterMode.MutBorrow or ParameterMode.TerminalExchange)
            {
                // A writable formal can reborrow existing exclusive authority.
                // A caller-owned place (including a projection) must explicitly
                // establish its loan; a fresh temporary is not a proven place.
                if (value.Binding is null || value.Binding.Owns && !value.ExplicitBorrow)
                    throw Error("BORROW", "E_BORROW_MUT_REQUIRED: writable formal requires borrow! of an owning place");
                EnsureWritable(value);
            }
            return value;
        }

        private void RequireType(Value value, NominalType expected)
        {
            if (value.Type == expected) return;
            if (Implements(value.Type, expected) || ExtendsError(value.Type, expected)) return;
            if (value.Type.Row) throw RowEscapes("a stored row is only borrowed");
            if (value.Type == Double && expected == Int)
                throw Error("TYPE", "E_TYPE: type mismatch: a double does not become an int by itself; Integer.div_trunc(a, b) divides whole numbers");
            throw Error("TYPE", $"expected {DescribeHandle(expected)}, found {DescribeHandle(value.Type)}");
        }

        // `take! self.slot` leaves an empty value behind, so the object stays whole
        // if the rest of the method fails. The method still has to assign it again.
        private string? TakeOwnField(Value receiver, Field field, string code) =>
            receiver.Binding == selfBinding && receiver.Writable && field.Rebind && receiver.Path.Length == 0 && !method!.Constructor
                ? field.Type.Option ? $"OwnedMove.Replace(ref {code}, {TypeCode(field.Type)}.None())"
                    : field.Type.OwningEnum ? EmptyVariant(field.Type) is { } empty ? $"OwnedMove.Replace(ref {code}, {empty})" : null
                    : field.Type.Array || field.Type.Inverted ? $"OwnedMove.Replace(ref {code}, new {TypeCode(field.Type)}())" : null
                : null;

        private void RequireWholeSelf()
        {
            if (selfBinding is { MovedProjections.Count: > 0 })
                throw Error("MOVED", "assign self" + selfBinding.MovedProjections.First() + " again before the method returns");
        }

        // `val (a, b) = pair`, not `val (fnc(int) => int) change = ...`.
        private bool AtTupleDestructure()
        {
            int close = index + 1;
            for (int nested = 0; close < tokens.Count; close++)
            {
                if (tokens[close].Text == "(") nested++;
                else if (tokens[close].Text == ")" && --nested == 0) break;
            }
            return close + 1 < tokens.Count && tokens[close + 1].Text == "=" && tokens[close + 2].Text != ">";
        }

        private static string DescribeType(NominalType type) => type.Callable ? DescribeFunctionType(type) :
            type.Product ? $"({string.Join(", ", type.Elements.Select(DescribeType))})" : type.Argument is not { } argument ? type.Name :
            type.Error is { } error ? $"{type.Name}<{DescribeType(argument)}, {DescribeType(error)}>" :
            $"{type.Name}<{DescribeType(argument)}>";

        private Value Binary(string op, Value left, Value right)
        {
            if (op == "is")
            {
                if (!left.Type.Shared || left.Type != right.Type ||
                    left.Mode == Access.Owned || right.Mode == Access.Owned)
                    throw Error("IDENTITY", "is requires two live Shared handles of the same nominal type");
                return new Value(Bool, Access.Value, $"object.ReferenceEquals({left.Code}, {right.Code})");
            }
            if (op is "&&" or "||")
            {
                RequireType(left, Bool); RequireType(right, Bool);
                return new Value(Bool, Access.Value, $"({left.Code} {op} {right.Code})");
            }
            if (WorksOnDouble(op, left.Type, right.Type)) return DoubleBinary(op, left, right);
            if (op is "eq" or "neq" or "==" or "!=" or "!eq")
            {
                // Two generic channel types can turn out to be one.
                if (left.Type.Channel && right.Type.Channel && (left.Type == right.Type || typeArguments is not null))
                    return new Value(Bool, Access.Value, $"{(op is "eq" or "==" ? "" : "!")}object.ReferenceEquals({left.Code}, {right.Code})");
                if (left.Type.OwningEnum)
                    throw Error("EQUALITY", "E_EQUALITY: an enum that holds an object, an array or itself cannot be compared yet; use match");
                if (!left.Type.Scalar && !left.Type.Enum || left.Type != right.Type)
                    throw Error("EQUALITY", "value equality requires the same scalar type");
                string comparison = op is "eq" or "==" ? "==" : "!=";
                return new Value(Bool, Access.Value, $"({left.Code} {comparison} {right.Code})");
            }
            if (op == "+" && left.Type == Text && right.Type == Text)
                return new Value(Text, Access.Value, $"({left.Code} + {right.Code})");
            RequireType(left, Int); RequireType(right, Int);
            if (op is "<" or ">" or "<=" or ">=")
                return new Value(Bool, Access.Value, $"({left.Code} {op} {right.Code})");
            if (op is "<<<" or ">>>" or "ashr")
            {
                string shift = op switch { "<<<" => "<<", ">>>" => ">>>", _ => ">>" };
                // Checked count conversion and explicit interval reject CLR's
                // masked shift-distance behavior.
                return new Value(Int, Access.Value,
                    $"({left.Code} {shift} GuestShift.Count({right.Code}))");
            }
            if (op == "^^") op = "^";
            return new Value(Int, Access.Value, $"checked({left.Code} {op} {right.Code})");
        }
    }
}

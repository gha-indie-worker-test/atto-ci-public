namespace Ores.Net.Compiler;

// Generic functions, classes, interfaces and enums. Every distinct set of type arguments
// gets its own C# declaration, read again from the same source with those types.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private enum TemplateKind { Interface, Class, Function, Enum }

        /// <summary>A generic declaration. <c>Body</c> is the token after its type parameters.</summary>
        private sealed record Template(TemplateKind Kind, SourceScope Scope, int Body, string[] Parameters, bool Public, bool Suspend = false)
        {
            /// <summary>The class of a method with type parameters of its own.</summary>
            internal Class? Owner { get; init; }
            internal bool Static { get; init; }
            internal int End { get; set; }
            /// <summary>Generic functions with the same name that take another number of arguments.</summary>
            internal List<(string Name, Template Template)> Overloads { get; } = [];
            /// <summary>What a parameter promises: `Eq` if its values can be compared, `Sendable` if a task may have them.</summary>
            internal required Dictionary<string, string> Limits { get; init; }
            /// <summary>Methods written outside a generic class: `mtd (mut self: Box&lt;T&gt;) name`, after `mtd`.</summary>
            internal List<(SourceScope Scope, int At, bool Public, bool Suspend)> Methods { get; } = [];
            /// <summary>Where the methods of its `impl` blocks start.</summary>
            internal List<(SourceScope Scope, int At)> Implementations { get; } = [];
        }

        private const int MaxInstances = 1024, MaxInstanceName = 65_536;
        // By the name of a generic class, interface or enum with its type arguments: the name without them.
        private readonly Dictionary<string, string> instanceOf = new(StringComparer.Ordinal);
        private readonly Dictionary<string, Template> templates = new(StringComparer.Ordinal);
        // What the type parameters of the declaration being read or compiled stand for.
        private IReadOnlyDictionary<string, NominalType>? typeArguments;
        private int instances;
        private bool declarationsRead;
        // A method of a generic class is compiled when it is called, because it may
        // need more of a type than another method does, such as a copyable one.
        private readonly HashSet<Method> usedMembers = [];
        private readonly Queue<Method> pendingMembers = [];

        private bool GenericFunctions => templates.Values.Any(template => template.Kind == TemplateKind.Function);

        // Collected before other declarations, so a name can be used before its
        // declaration, or from another unit.
        private void DiscoverTemplates()
        {
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                int braces = 0;
                // Inside a class or an actor, whose generic methods belong to it.
                bool members = false;
                for (int at = 0; at + 2 < tokens.Count; at++)
                {
                    string word = tokens[at].Text;
                    braces += word == "{" ? 1 : word == "}" ? -1 : 0;
                    if (braces != 0) continue;
                    if (word == "define")
                        members = tokens.Skip(at + 1).Take(4).TakeWhile(token => token.Text is not ("module" or "as")).Any(token => token.Text is "class" or "interface" or "actor");
                    else if (word == "end") members = false;
                    if (word == "fnc" && members || word is not ("interface" or "class" or "fnc" or "enum") || tokens[at + 2].Text != "<" ||
                        tokens[at + 3].Text is "lt" or "lifetime" || at > 0 && tokens[at - 1].Text == "static") continue;
                    TemplateKind kind = word switch { "interface" => TemplateKind.Interface, "class" => TemplateKind.Class, "enum" => TemplateKind.Enum, _ => TemplateKind.Function };
                    bool isPublic = false, suspend = false;
                    for (int before = at - 1; before >= 0 && tokens[before].Text is "pub" or "define" or "susp" or "suspends" or "async" or "inverted"; before--)
                    {
                        isPublic |= tokens[before].Text == "pub";
                        suspend |= tokens[before].Text is "susp" or "suspends" or "async";
                    }
                    index = at + 1;
                    string name = currentScope.Canonical(Name());
                    if (!TryReadTypeParameters(out string[] parameters, out Dictionary<string, string> limits)) continue;
                    if (kind != TemplateKind.Function && limits.ContainsValue("Sendable"))
                        throw Error("GENERIC", "only a function can limit a type parameter to Sendable: a class is checked where its suspending methods are called");
                    var template = new Template(kind, scope, index, parameters, isPublic, suspend) { Limits = limits };
                    if (!templates.TryAdd(name, template))
                    {
                        Template first = templates[name];
                        int arity = kind == TemplateKind.Function ? Formals(template).Count : 0;
                        if (kind != TemplateKind.Function || first.Kind != kind || Formals(first).Count == arity ||
                            first.Overloads.Exists(other => Formals(other.Template).Count == arity))
                            throw Error("DUPLICATE", "generic declaration " + name);
                        first.Overloads.Add(($"{name}_takes_{arity}", template));
                    }
                    if (suspend && kind == TemplateKind.Function) RequireSendableParameters(name, parameters, limits);
                }
            }
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                DiscoverImplementations();
                for (int at = 0; at + 4 < tokens.Count; at++)
                {
                    if (tokens[at].Text != "mtd" || tokens[at + 1].Text != "(") continue;
                    index = at + 2;
                    Take("mut");
                    if (Take("self")) { if (!Take(":")) continue; Take("mut"); }
                    if (templates.GetValueOrDefault(currentScope.Canonical(Current.Text)) is not { Kind: TemplateKind.Class } template) continue;
                    bool suspend = at > 0 && tokens[at - 1].Text is "susp" or "suspends";
                    int modifier = at - (suspend ? 2 : 1);
                    template.Methods.Add((scope, at + 1, modifier >= 0 && tokens[modifier].Text == "pub", suspend));
                }
            }
        }

        // A function that may wait can go on in another thread, so what it takes and
        // returns has to be safe there: atto-spec language/generic-callables-v1.md.
        private void RequireSendableParameters(string name, string[] parameters, Dictionary<string, string> limits)
        {
            int start = index;
            for (; Current.Text is not ("{" or ";" or ""); index++)
                if (parameters.Contains(Current.Text) && tokens[index - 1].Text != "." && limits.GetValueOrDefault(Current.Text) != "Sendable")
                    throw Error("GENERIC", $"E_GENERIC_BOUND: {PlainName(name)} may wait while it holds a {Current.Text}, so it needs `{Current.Text}: Sendable`");
            index = start;
        }

        private bool IsSendable(NominalType type) => !ContainsFunction(type) && !ContainsNioOwner(type);

        // A class and a method cannot state the limit, so every call of a method that may wait proves it.
        private void RequireSendableArguments(Method target)
        {
            foreach (var (parameter, argument) in target.TypeArguments ?? new Dictionary<string, NominalType>())
                if (!IsSendable(argument))
                    throw Error("GENERIC", $"E_GENERIC_BOUND: {PlainName(target.Name)} may wait, so its {parameter} has to be Sendable, and {DescribeType(argument)} is not");
        }

        // `<T, U: Eq, V: Sendable>`. A lifetime binder among them belongs to another feature.
        private bool TryReadTypeParameters(out string[] parameters, out Dictionary<string, string> limits)
        {
            limits = new Dictionary<string, string>(StringComparer.Ordinal);
            var names = new List<string>();
            parameters = [];
            Expect("<");
            do
            {
                if (Current.Text is "lt" or "lifetime") return false;
                string parameter = Name();
                if (names.Contains(parameter)) throw Error("DUPLICATE", "type parameter " + parameter);
                names.Add(parameter);
                if (!Take(":")) continue;
                if (Current.Text is not ("Eq" or "Sendable"))
                    throw Error("GENERIC", "a type parameter can be limited to Eq or Sendable, not to " + Current.Text);
                limits.Add(parameter, Current.Text);
                index++;
            } while (Take(","));
            Expect(">");
            parameters = [.. names];
            return true;
        }

        private bool IsTemplate(string name, TemplateKind kind) => templates.TryGetValue(name, out Template? template) && template.Kind == kind;

        // Moves past a generic class or interface, whose name was just read.
        private void SkipTypeDeclaration(string name)
        {
            for (int braces = 0; braces != 0 || Current.Text != "end"; index++)
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated declaration " + name);
                braces += Current.Text == "{" ? 1 : Current.Text == "}" ? -1 : 0;
            }
            Expect("end");
        }

        // Moves past a generic function or method, from anywhere in its signature.
        private void SkipCallable()
        {
            while (Current.Text is not ("{" or ";"))
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated callable");
                index++;
            }
            if (Take(";")) return;
            int braces = 0;
            do
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated callable body");
                braces += Current.Text == "{" ? 1 : Current.Text == "}" ? -1 : 0;
                index++;
            } while (braces != 0);
        }

        // `<int, String>` after the name, and the name of the instance.
        private (string Key, Dictionary<string, NominalType> Arguments) ReadTypeArguments(string name, Template template)
        {
            if (template.Kind == TemplateKind.Function && Current.Text == "(") return InstanceOf(name, template, InferTypeArguments(name, template));
            if (Current.Text != "<")
                throw Error("GENERIC", $"{PlainName(name)} needs its type arguments, as in {PlainName(name)}<{string.Join(", ", template.Parameters)}>");
            Expect("<");
            var arguments = new List<NominalType>();
            do { arguments.Add(ReadType()); } while (Take(","));
            Expect(">");
            if (arguments.Count != template.Parameters.Length)
                throw Error("TYPE", $"{PlainName(name)} takes {template.Parameters.Length} type arguments");
            return InstanceOf(name, template, arguments);
        }

        private (string Key, Dictionary<string, NominalType> Arguments) InstanceOf(string name, Template template, IReadOnlyList<NominalType> arguments)
        {
            foreach (var (parameter, argument) in template.Parameters.Zip(arguments))
            {
                if (argument.Void) throw Error("TYPE", "void cannot be a type argument");
                string? limit = template.Limits.GetValueOrDefault(parameter);
                if (limit == "Sendable" && !IsSendable(argument))
                    throw Error("GENERIC", $"E_GENERIC_BOUND: {PlainName(name)} needs a Sendable {parameter}, and {DescribeType(argument)} is not");
                if (limit == "Eq" && !argument.Scalar && !argument.Enum)
                    throw Error("EQUALITY", $"{PlainName(name)} compares {parameter}, and {DescribeType(argument)} has no equality");
            }
            string suffix = "_of" + string.Concat(arguments.Select(argument => "_" + IdentifierPart(DescribeType(argument))));
            // `Grow<T>` with a field of type `Grow<Box<T>>` names a longer type at every step.
            if (suffix.Length > MaxInstanceName)
                throw Error("LIMIT", $"E_GENERIC_LIMIT: the type arguments of {PlainName(name)} are nested too deeply; does it contain a larger copy of itself?");
            return (suffix,
                template.Parameters.Zip(arguments).ToDictionary(pair => pair.First, pair => pair.Second, StringComparer.Ordinal));
        }

        // Reads part of a template with its own source and type arguments.
        private void InTemplate(SourceScope scope, int at, IReadOnlyDictionary<string, NominalType> arguments, Action read)
        {
            if (++instances > MaxInstances) throw Error("LIMIT", "generic instances");
            var (outerScope, outerIndex, outerArguments) = (currentScope, index, typeArguments);
            SwitchScope(scope, at);
            typeArguments = arguments;
            read();
            SwitchScope(outerScope, outerIndex);
            typeArguments = outerArguments;
        }

        // `Indexed<int>` or `Box<int>`, after its name.
        private NominalType InstantiateType(string name, Template template)
        {
            (string suffix, Dictionary<string, NominalType> arguments) = ReadTypeArguments(name, template);
            string key = name + suffix;
            if (classes.ContainsKey(key)) return new NominalType(key);
            var owner = new Class(key, template.Scope.Unit.Identity, template.Public, interfaceType: template.Kind == TemplateKind.Interface) { TypeArguments = arguments };
            classes.Add(key, owner);
            instanceOf.Add(key, name);
            InTemplate(template.Scope, template.Body, arguments, () =>
            {
                if (owner.Interface) ReadInterfaceBody(owner);
                else ReadClassBody(owner);
            });
            foreach (var attached in template.Methods)
            {
                SwitchScopeFor(attached.Scope, attached.At, out string[] parameters, out bool mutable, out bool named, out int after);
                if (parameters.Length != template.Parameters.Length)
                    throw Error("TYPE", $"{PlainName(name)} takes {template.Parameters.Length} type parameters");
                var own = parameters.Zip(template.Parameters).ToDictionary(pair => pair.First, pair => arguments[pair.Second], StringComparer.Ordinal);
                InTemplate(attached.Scope, after, own, () =>
                    AddMember(owner, ReadMethod(key, attached.Public, suspend: attached.Suspend) with { MutableReceiver = mutable, PlainReceiver = !named }));
            }
            foreach (var block in template.Implementations)
                InTemplate(block.Scope, block.At, arguments, () => ReadImplementationMembers(owner));
            if (declarationsRead)
            {
                InferReceivers();
                var (scope, at) = (currentScope, index);
                ValidateClass(owner);
                ValidateNominalFieldDefaults();
                SwitchScope(scope, at);
            }
            return new NominalType(key);
        }

        // `(mut self: Box<T>)`, `(Box<T> self)` or `(Box<T>)`: the names it gives the type parameters.
        private void SwitchScopeFor(SourceScope scope, int at, out string[] parameters, out bool mutable, out bool named, out int after)
        {
            var (outerScope, outerIndex) = (currentScope, index);
            SwitchScope(scope, at);
            Expect("(");
            mutable = Take("mut");
            bool first = Take("self");
            if (first) { Expect(":"); mutable |= Take("mut"); }
            Name();
            if (Current.Text != "<" || !TryReadTypeParameters(out parameters, out _)) throw Error("GENERIC", "a method of a generic class names its type parameters");
            if (!first) mutable |= Take("mut");
            named = first || mutable || Current.Text != ")";
            if (!first && named) Expect("self");
            Expect(")");
            after = index;
            SwitchScope(outerScope, outerIndex);
        }

        // Of functions with one name, the one that takes as many arguments as the call gives.
        private (string Name, Template Template) SelectOverload(string name, Template template, int given)
        {
            if (template.Overloads.Count == 0) return (name, template);
            int open = Current.Text == "<" ? TypeListEnd(tokens, index, signature: true) + 1 : index;
            if (tokens[open].Text != "(")
                throw Error("CALL", $"several functions are called {PlainName(name)}; call one, or wrap it in a lambda");
            int arity = Slices(tokens, open).Count + given;
            if (Formals(template).Count == arity) return (name, template);
            int at = template.Overloads.FindIndex(other => Formals(other.Template).Count == arity);
            return at >= 0 ? template.Overloads[at] : throw Error("CALL", $"no function {PlainName(name)} takes {arity} arguments");
        }

        // `map<int, bool>`, after its name.
        private Method InstantiateFunction(string name, Template template, NominalType? receiver = null)
        {
            RefuseInMigration();
            (name, template) = SelectOverload(name, template, receiver is null ? 0 : 1);
            return InstantiateFunction(name, template, receiver is null ? ReadTypeArguments(name, template)
                : InstanceOf(name, template, InferTypeArguments(name, template, receiver)));
        }

        private Method InstantiateFunction(string name, Template template, IReadOnlyList<NominalType> types)
        {
            RefuseInMigration();
            return InstantiateFunction(name, template, InstanceOf(name, template, types));
        }

        private Method InstantiateFunction(string name, Template template, (string Suffix, Dictionary<string, NominalType> Arguments) instance)
        {
            var (suffix, arguments) = instance;
            if (functions.TryGetValue(name + suffix, out Method? known)) return known;
            Method? declaration = null;
            InTemplate(template.Scope, template.Body, arguments, () =>
            {
                declaration = ReadMethod(null, template.Public, suspend: template.Suspend, named: PlainName(name) + suffix);
                functions.Add(name + suffix, declaration);
                ValidateSignature(declaration);
            });
            return declaration!;
        }

        // A type argument may be private to the unit that gives it.
        private bool FromTypeArgument(NominalType type)
        {
            static bool Mentions(NominalType? within, NominalType type) => within is not null &&
                (within.Name == type.Name || Mentions(within.Argument, type) || Mentions(within.Error, type));
            return typeArguments?.Values.Any(argument => Mentions(argument, type)) == true;
        }

        // A class may use the private members of every instance: `Box<int>` those of `Box<String>`.
        private bool MayUsePrivate(Class owner) => method!.Owner is { } user && (SameOwner(user, owner.Name) ||
            instanceOf.TryGetValue(user, out string? declared) && instanceOf.GetValueOrDefault(owner.Name) == declared);

        // C# sees one class for each set of type arguments, so the check above is the only one.
        private static string MemberAccess(Class owner, bool isPublic) => isPublic || owner.Struct || owner.TypeArguments is not null ? "internal" : "private";

        private void UseMember(Method target)
        {
            if (target.Owner is { } owner && !target.SignatureOnly && classes[owner] is { TypeArguments: not null } or { RowOf: not null } && usedMembers.Add(target))
                pendingMembers.Enqueue(target);
        }

        // Compiling a body can name new instances, so this runs until nothing is left.
        private void EmitInstances(HashSet<string> emittedFunctions, Action emitClasses)
        {
            while (true)
            {
                emitClasses();
                EmitEnums();
                if (pendingMembers.TryDequeue(out Method? member))
                {
                    Line(0, member.Owner is not { } owner ? "internal static partial class NominalProgram"
                        : $"internal {(classes[owner].RowOf is null ? "sealed partial class" : "readonly partial struct")} {TypeIdentifier(owner)}");
                    Line(0, "{");
                    EmitMethod(member);
                    Line(0, "}");
                    continue;
                }
                if (functions.Values.FirstOrDefault(function => !emittedFunctions.Contains(CallableCode(function))) is not { } next) return;
                emittedFunctions.Add(CallableCode(next));
                Line(0, "internal static partial class NominalProgram");
                Line(0, "{");
                EmitMethod(next);
                Line(0, "}");
            }
        }
    }
}

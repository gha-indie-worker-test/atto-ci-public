namespace Ores.Net.Compiler;

/// <summary>
/// Extension methods: functions with a receiver, which are called like methods
/// (atto-spec extension-methods-v1).
///
/// `extension mtd (T self) f(...)` is a function of its file under a name that no
/// source text can spell, with the receiver as its first parameter. A call
/// `value.f(...)` finds it by the exact type of `value` among the extensions that
/// the calling file declares or imports by name. From there on it is an ordinary
/// direct call.
/// </summary>
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // A source name never starts with a digit.
        private const string ExtensionPrefix = "0extension_";

        /// <summary>The extensions that each file can call, by file and name.</summary>
        private readonly Dictionary<(string Unit, string Name), List<Method>> activeExtensions = [];

        /// <summary>The members of the built-in receivers on any backend, so that the same call means the same everywhere.</summary>
        private static readonly HashSet<string> ScalarMembers = ["to_string", "size"];
        private static readonly HashSet<string> TextMembers =
            ["to_string", "size", "length", "trim", "codepoints", "utf8_bytes", "starts_with", "ends_with",
             "contains_literal", "replace_literal", "split_literal", "is_identifier", "is_route_segment"];

        private static bool IsExtension(Method declaration) => declaration.Name.StartsWith(ExtensionPrefix, StringComparison.Ordinal);

        /// <summary>The name that the source has for a function.</summary>
        private static string Written(string name) => name.StartsWith(ExtensionPrefix, StringComparison.Ordinal) ? name[ExtensionPrefix.Length..] : name;

        // Alone, `extension` is an ordinary name.
        private bool AtExtension() => Current.Text == "extension" && tokens[index + 1].Text == "mtd";

        private void ReadExtension(bool isPublic)
        {
            const string form = "write the receiver of an extension as `(T self)`, `(self: T)` or `(mut self: T)`";
            Expect("extension"); Expect("mtd"); Expect("(");
            bool mutable = Take("mut"), first = Take("self");
            if (first) Expect(":");
            else if (mutable) throw Error("EXTENSION", form);
            string written = Current.Text;
            CheckReceiverName(written);
            NominalType type = ReadType();
            if (!first && !Take("self") || !Take(")")) throw Error("EXTENSION", form);
            if (mutable && type.Copy) throw RefusedReceiver(written, "only the receiver of a struct or class may be `mut self`");
            string name = Name();
            if (Current.Text == "<") throw Error("EXTENSION", $"E_UNSUPPORTED: the extension {name} has type parameters");
            var receiver = new Parameter("self", type,
                type.Copy ? ParameterMode.Value : mutable ? ParameterMode.MutBorrow : ParameterMode.Borrow, Writable: mutable);
            Method declaration = ReadMethod(null, isPublic, named: ExtensionPrefix + name, receiver: receiver);
            if (!functions.TryAdd(currentScope.Canonical(declaration.Name), declaration))
                throw Error("DUPLICATE", $"E_DUPLICATE: extension {name} is declared twice in this file");
        }

        // An actor or a generic type is not a type that ReadType knows by now.
        private void CheckReceiverName(string written)
        {
            string key = currentScope.Canonical(written);
            if (mailActorKeys.Contains(key) || localActors.ContainsKey(key) || httpActors.ContainsKey(key) || forwardActors.ContainsKey(key))
                throw RefusedReceiver(written, "a receiver is a scalar, a String or a plain struct, class or enum");
            if (tokens[index + 1].Text == "<" || templates.ContainsKey(key)) throw RefusedReceiver(written, "a generic type has no extensions");
        }

        private FormatException RefusedReceiver(string written, string reason) =>
            Error("EXTENSION", $"E_EXTENSION_RECEIVER: {written} cannot be extended; {reason}");

        // Once every type is known.
        private void CheckReceiver(Method declaration)
        {
            NominalType type = declaration.Parameters[0].Type;
            string? home = type.Scalar ? null
                : type.Enum || type.OwningEnum ? EnumOf(type) is { TypeArguments: null } choice ? choice.Unit : ""
                : classes.TryGetValue(type.Name, out Class? owner) && type.Argument is null && !IsErrorClass(type) &&
                    owner is { Interface: false, ActorState: false, RowOf: null, TypeArguments: null } ? owner.Unit : "";
            string written = DescribeType(type);
            if (home is null) return;
            if (home.Length == 0) throw RefusedReceiver(written, "a receiver is a scalar, a String or a plain struct, class or enum");
            if (home == declaration.Unit || SourceNamespace(home) is { } own && own == SourceNamespace(declaration.Unit))
                throw Error("EXTENSION", $"E_EXTENSION_OWNED: {written} is declared in this namespace; write an ordinary `mtd`");
        }

        // `use namespace a.b;` or `namespace a.b;`. A folder namespace also depends on the folder.
        private string? SourceNamespace(string unit)
        {
            List<Token> source = sourceByIdentity[unit].Tokens;
            int at = source[0].Text == "use" ? 1 : 0;
            bool folder = source[at].Text == "folder";
            if (folder) at++;
            if (source[at].Text != "namespace") return null;
            string name = string.Concat(source.Skip(at + 1).TakeWhile(token => token.Text is not (";" or "")).Select(token => token.Text));
            return folder ? "folder:" + unit[..(unit.LastIndexOf('/') + 1)] : name;
        }

        // Lists the extensions of each file. The first message does not depend on the order of a hash table.
        private void ActivateExtensions()
        {
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                string prefix = scope.Canonical(ExtensionPrefix);
                foreach (var (key, declaration) in functions.Where(entry => entry.Key.StartsWith(prefix, StringComparison.Ordinal))
                    .OrderBy(entry => entry.Key, StringComparer.Ordinal))
                {
                    string name = Written(declaration.Name);
                    if (functions.ContainsKey(scope.Canonical(name)) || templates.ContainsKey(scope.Canonical(name)))
                        throw Error("DUPLICATE", $"E_DUPLICATE: {name} is an extension, so the file can declare no other function or extension of that name");
                    CheckReceiver(declaration);
                    Activate(scope, name, declaration);
                }
                foreach (ResolvedSourceImport import in scope.Unit.Imports.Where(import => import.Import.Kind == "extension"))
                    Activate(scope, import.Import.Name, ImportedExtension(import));
            }
        }

        private Method ImportedExtension(ResolvedSourceImport import)
        {
            SourceScope target = sourceByIdentity[import.TargetIdentity];
            string name = import.Import.ExportedName ?? import.Import.Name;
            if (functions.TryGetValue(target.Canonical(ExtensionPrefix + name), out Method? declaration))
                return declaration.Public ? declaration : throw Error("VISIBILITY", "E_PRIVATE: private extension " + name);
            throw Error("IMPORT", KindOf(target.Canonical(name)) is { } kind
                ? $"E_IMPORT_KIND: {name} is not an extension; write `import {kind}`" : "E_UNBOUND: the file declares no extension " + name);
        }

        // The word that imports a declaration, if the file has it.
        private string? KindOf(string key) =>
            functions.ContainsKey(key) ? "fnc" : enums.ContainsKey(key) ? "enum" :
            classes.TryGetValue(key, out Class? type) ? type.Interface ? "interface" : type.Struct ? "struct" : "class" :
            templates.TryGetValue(key, out Template? template) ? template.Kind == TemplateKind.Function ? "fnc" : template.Kind.ToString().ToLowerInvariant() : null;

        /// <summary>Why an import by name finds nothing it may use.</summary>
        private string ImportRefusal(SourceScope target, string name, string wanted) =>
            functions.ContainsKey(target.Canonical(ExtensionPrefix + name)) ? "E_IMPORT_KIND: write `import extension`"
                : KindOf(target.Canonical(name)) is not { } kind ? "E_UNBOUND"
                : kind == wanted ? "E_PRIVATE" : $"E_IMPORT_KIND: write `import {kind}`";

        private void Activate(SourceScope scope, string name, Method declaration)
        {
            NominalType receiver = declaration.Parameters[0].Type;
            bool member = receiver == Text ? TextMembers.Contains(name) : receiver.Scalar ? ScalarMembers.Contains(name) :
                classes.TryGetValue(receiver.Name, out Class? owner) && (
                    owner.Fields.Any(field => field.Name == name && (field.Public || SharesNamespace(owner.Unit, scope))) ||
                    owner.Methods.GetValueOrDefault(name) is { } methods && methods.Any(method => method.Public || SharesNamespace(owner.Unit, scope)) ||
                    owner.GenericMethods.ContainsKey(name));
            string? reason = name is "call" or "apply" or "init" or "receive" ? "that name belongs to the compiler"
                : member ? "the receiver has a member of that name" : null;
            if (reason is not null)
                throw Error("EXTENSION", $"E_EXTENSION_SHADOWS_MEMBER: an extension cannot be named {name} here; {reason}");
            if (!activeExtensions.TryGetValue((scope.Unit.Identity, name), out List<Method>? active))
                activeExtensions.Add((scope.Unit.Identity, name), active = []);
            if (active.Any(other => other.Parameters[0].Type == receiver))
                throw Error("DUPLICATE", $"E_DUPLICATE: two extensions {name} for the same type are active in one file");
            active.Add(declaration);
        }

        private bool SharesNamespace(string unit, SourceScope scope) =>
            unit == scope.Unit.Identity || SourceNamespace(unit) is { } own && own == SourceNamespace(scope.Unit.Identity);

        private IReadOnlyList<Method> ExtensionsNamed(string unit, string name) => activeExtensions.GetValueOrDefault((unit, name)) ?? [];

        // A row of a column store is read and written like the object it stands for.
        private Method? FindExtension(NominalType receiver, string name)
        {
            NominalType type = receiver.Row ? ElementOf(receiver) : receiver;
            return ExtensionsNamed(currentScope.Unit.Identity, name).FirstOrDefault(declaration => declaration.Parameters[0].Type == type);
        }

        private Value CallExtension(Method target, Value receiver)
        {
            if (target.Parameters[0].Mode == ParameterMode.MutBorrow) EnsureWritable(receiver);
            else EnsureReadable(receiver);
            RequireRetainableValue(receiver);
            return Call(target, "NominalProgram.", receiver);
        }

        private bool OnlyAnExtension(string name) => ExtensionsNamed(currentScope.Unit.Identity, name).Count != 0;
    }
}

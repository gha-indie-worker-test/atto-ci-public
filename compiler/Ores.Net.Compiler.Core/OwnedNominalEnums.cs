using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // Nominal enums: `define enum Msg { Run { id: int }, Stop }`, qualified
        // construction, equality, and exhaustive `match ... over on ...`. An enum
        // of plain values is an immutable copy; it becomes one readonly struct.
        // An enum with a field that has an owner, such as an object, an array or the
        // enum itself, owns its fields and has one owner too; it becomes a class.
        private const string EnumPrefix = "Enum:", CasePrefix = "EnumCase:", OwningEnumPrefix = "OwningEnum:", OwningCasePrefix = "OwningEnumCase:";
        private const int MaximumEnumFields = 31;
        private const int MaximumEnumSize = 1024;
        private sealed record EnumVariant(string Name, IReadOnlyList<(string? Name, NominalType Type)> Fields);
        private sealed class EnumDeclaration(string key, string unit, bool isPublic, SourceScope? scope = null, int at = 0)
        {
            /// <summary>Where its variants start.</summary>
            internal (SourceScope? Scope, int At) Source { get; } = (scope, at);
            /// <summary>What the type parameters of a generic enum stand for in this instance.</summary>
            internal IReadOnlyDictionary<string, NominalType>? TypeArguments { get; init; }
            /// <summary>A field has an owner. Known once the variants are read.</summary>
            internal bool Owns { get; set; }
            internal bool Reading { get; set; }
            internal bool Read { get; set; }
            internal string Key { get; } = key;
            internal string Unit { get; } = unit;
            internal bool Public { get; } = isPublic;
            internal List<EnumVariant> Variants { get; } = [];
            internal bool Plain => Variants.All(variant => variant.Fields.Count == 0);
        }
        private readonly Dictionary<string, EnumDeclaration> enums = new(StringComparer.Ordinal);

        private static string EnumIdentifier(string key) => "Enum_" + key;
        private static string EnumField(int variant, int field) =>
            "F" + variant.ToString(CultureInfo.InvariantCulture) + "_" + field.ToString(CultureInfo.InvariantCulture);
        private EnumDeclaration EnumOf(NominalType type) => enums[type.Name[(type.Name.IndexOf(':') + 1)..]];

        private bool AtEnumDeclaration(int at) => tokens[at].Text == "enum" && at + 2 < tokens.Count &&
            tokens[at + 2].Text is "{" or "as" or "<";

        private IEnumerable<NominalType> EnumFields(NominalType type) => EnumOf(type).Variants.SelectMany(variant => variant.Fields).Select(field => field.Type);

        /// <summary>The type of an enum. This reads its variants first, because they say whether it has an owner.</summary>
        private NominalType EnumType(EnumDeclaration declared)
        {
            // An enum inside itself is held by its handle, and so has an owner.
            if (declared.Reading) declared.Owns = true;
            else if (!declared.Read)
            {
                if (enumNesting >= MaximumEnumSize) throw TooManyEnumValues(declared);
                var (outerScope, outerIndex, outerArguments) = (currentScope, index, typeArguments);
                SwitchScope(declared.Source.Scope!, declared.Source.At);
                typeArguments = declared.TypeArguments;
                declared.Reading = true;
                enumNesting++;
                ReadEnumVariants(declared);
                enumNesting--;
                declared.Reading = false;
                declared.Read = true;
                declared.Owns |= declared.Variants.Any(variant => variant.Fields.Any(field => field.Type.Owned));
                if (!declared.Owns) EnumSize(declared);
                SwitchScope(outerScope, outerIndex);
                typeArguments = outerArguments;
                if (enumNesting == 0) RequirePossibleValues();
                if (declarationsRead) ValidateEnum(declared);
            }
            return new NominalType((declared.Owns ? OwningEnumPrefix : EnumPrefix) + declared.Key);
        }

        /// <summary>A value of an owning enum that holds nothing, if it has such a variant.</summary>
        private string? EmptyVariant(NominalType type) => EnumOf(type).Variants.FindIndex(variant => variant.Fields.Count == 0) is >= 0 and var variant
            ? $"new {TypeCode(type)}({variant.ToString(CultureInfo.InvariantCulture)}L)" : null;

        private int enumNesting;
        private readonly HashSet<EnumDeclaration> possibleEnums = [];

        // A value exists only if some variant needs no value of the enum itself.
        private void RequirePossibleValues()
        {
            EnumDeclaration[] open = [.. enums.Values.Where(declared => declared.Read && !possibleEnums.Contains(declared))];
            for (bool changed = true; changed;)
            {
                changed = false;
                foreach (EnumDeclaration declared in open)
                    if (!possibleEnums.Contains(declared) && declared.Variants.Any(variant => variant.Fields.All(field =>
                        !field.Type.Enum && !field.Type.OwningEnum || possibleEnums.Contains(EnumOf(field.Type)))))
                        changed = possibleEnums.Add(declared);
            }
            if (open.FirstOrDefault(declared => !possibleEnums.Contains(declared)) is { } impossible)
                throw Error("TYPE", $"every variant of {EnumLabel(impossible)} contains another {EnumLabel(impossible)}, so no value of it can be made");
        }

        private string EnumLabel(EnumDeclaration declared) => PlainName(instanceOf.GetValueOrDefault(declared.Key, declared.Key));

        /// <summary>What an enum may own. Something that has to be closed, joined or awaited would be lost when the enum is dropped.</summary>
        private bool EnumOwns(NominalType type) => type.Scalar || type.Enum || type.OwningEnum || IsMailActorReference(type) ||
            (type.Array || type.Option) && EnumOwns(type.Argument!) ||
            type.Result && (type.Argument!.Void || type.Argument == ErrorValue || EnumOwns(type.Argument!)) && (type.Error == ErrorValue || EnumOwns(type.Error!)) ||
            type is { Argument: null, Error: null } && classes.TryGetValue(type.Name, out Class? owner) && owner is { ActorState: false, NativeState: false, StoredState: false };

        private void ValidateEnum(EnumDeclaration declared)
        {
            if (!declared.Owns) return;
            var (outerScope, outerIndex, outerArguments) = (currentScope, index, typeArguments);
            SwitchScope(declared.Source.Scope!, declared.Source.At);
            typeArguments = declared.TypeArguments;
            foreach (var field in declared.Variants.SelectMany(variant => variant.Fields).ToArray())
            {
                ValidateType(field.Type);
                if (protocolParts.Count != 0 && HoldsHandle(field.Type)) throw ProtocolError("HANDLE", "an enum cannot keep a handle");
                if (!EnumOwns(field.Type)) throw Error("TYPE", "enum fields are int, double, bool, String, an enum, an object, an interface, an Array, an Option, a Result or the ActorRef of a general actor");
            }
            SwitchScope(outerScope, outerIndex);
            typeArguments = outerArguments;
        }

        // `Poll<int>` after the name, as a type. Arguments go by position or by name.
        private NominalType GenericEnumType(string name)
        {
            Template template = templates[name];
            if (Current.Text != "<")
                throw Error("GENERIC", $"{PlainName(name)} needs its type arguments, as in {PlainName(name)}<{string.Join(", ", template.Parameters)}>");
            Dictionary<string, NominalType> written = ReadEnumArguments(name, template);
            if (written.Count != template.Parameters.Length) throw Error("TYPE", $"{PlainName(name)} takes {template.Parameters.Length} type arguments");
            return EnumType(InstantiateEnum(name, template, written));
        }

        private Dictionary<string, NominalType> ReadEnumArguments(string name, Template template)
        {
            var written = new Dictionary<string, NominalType>(StringComparer.Ordinal);
            int position = 0;
            Expect("<");
            do
            {
                string parameter;
                if (tokens[index + 1].Text == "=")
                {
                    parameter = Name();
                    Expect("=");
                    if (!template.Parameters.Contains(parameter)) throw Error("TYPE", $"{PlainName(name)} has no type parameter {parameter}");
                }
                else parameter = position < template.Parameters.Length ? template.Parameters[position++]
                    : throw Error("TYPE", $"{PlainName(name)} takes {template.Parameters.Length} type arguments");
                if (!written.TryAdd(parameter, ReadType())) throw Error("DUPLICATE", "type argument " + parameter);
            } while (Take(","));
            Expect(">");
            return written;
        }

        private EnumDeclaration InstantiateEnum(string name, Template template, Dictionary<string, NominalType> written)
        {
            if (template.Scope != currentScope && !template.Public) throw Error("VISIBILITY", "private enum");
            var (suffix, arguments) = InstanceOf(name, template, [.. template.Parameters.Select(parameter => written[parameter])]);
            string key = name + suffix;
            if (enums.TryGetValue(key, out EnumDeclaration? known)) return known;
            if (++instances > MaxInstances) throw Error("LIMIT", "generic instances");
            var declared = new EnumDeclaration(key, template.Scope.Unit.Identity, template.Public, template.Scope, template.Body) { TypeArguments = arguments };
            enums.Add(key, declared);
            instanceOf.Add(key, name);
            return declared;
        }

        // By the place of a `with <...>` after a variant: the place after it.
        private readonly Dictionary<(SourceScope Scope, int At), int> clauses = [];

        /// <summary>
        /// The enum of the variant that is built here, if <paramref name="name"/>, just read, is a generic enum:
        /// `Poll&lt;int>.Pending`, or `Poll.Pending with &lt;T=int>`. The expected type gives what is not written, or else the fields do.
        /// </summary>
        private EnumDeclaration? GenericEnumToBuild(string name)
        {
            if (!IsTemplate(name, TemplateKind.Enum)) return null;
            Template template = templates[name];
            bool after = Current.Text == "<";
            Dictionary<string, NominalType> written = after ? ReadEnumArguments(name, template) : new(StringComparer.Ordinal);
            if (Current.Text != ".") throw Error("SYNTAX", $"expected a variant, as in {PlainName(name)}.{TemplateVariants(template).FirstOrDefault().Name}");
            int dot = index, clause = AfterVariant(dot);
            string variant = tokens[dot + 1].Text;
            if (!TemplateVariants(template).Any(known => known.Name == variant)) throw Error("TYPE", "unknown enum variant " + variant);
            if (tokens[clause].Text == "with" && tokens[clause + 1].Text == "<")
            {
                if (after) throw Error("GENERIC", $"the type arguments of {PlainName(name)} are written twice");
                index = clause + 1;
                written = ReadEnumArguments(name, template);
                clauses[(currentScope, clause)] = index;
                index = dot;
            }
            if (written.Count != template.Parameters.Length && expectedExpression is { } expected && (expected.Enum || expected.OwningEnum) &&
                EnumOf(expected) is { TypeArguments: { } wanted } type && instanceOf[type.Key] == name)
                foreach (var (parameter, argument) in wanted) written.TryAdd(parameter, argument);
            if (written.Count != template.Parameters.Length)
            {
                var (formals, names) = VariantFormals(template, variant);
                index = dot + 2;
                if (formals.Count == 0 || Current.Text is not ("{" or "("))
                    throw Error("GENERIC", $"nothing says what {template.Parameters.First(parameter => !written.ContainsKey(parameter))} is; write {PlainName(name)}<{string.Join(", ", template.Parameters)}>");
                NominalType[] found = InferTypeArguments(name, template, formals, names: names, given: written);
                index = dot;
                written = template.Parameters.Zip(found).ToDictionary(pair => pair.First, pair => pair.Second, StringComparer.Ordinal);
            }
            EnumDeclaration declared = InstantiateEnum(name, template, written);
            EnumType(declared);
            return declared;
        }

        // The place after `.Name`, `.Name(...)` or `.Name { ... }`.
        private int AfterVariant(int dot)
        {
            int at = dot + 2;
            if (at >= tokens.Count || tokens[at].Text is not ("{" or "(")) return Math.Min(at, tokens.Count - 1);
            for (int nested = 0; tokens[at].Text.Length != 0; at++)
            {
                nested += tokens[at].Text is "{" or "(" ? 1 : tokens[at].Text is "}" or ")" ? -1 : 0;
                if (nested == 0) return at + 1;
            }
            return at;
        }

        // The variants of a generic enum, and where the fields of each start and end.
        private static IEnumerable<(string Name, int From, int To)> TemplateVariants(Template template)
        {
            List<Token> source = template.Scope.Tokens;
            string close = source[template.Body].Text == "{" ? "}" : "end";
            int at = template.Body + 1;
            while (source[at].Text.Length != 0 && source[at].Text != close)
            {
                int from = at + 1;
                at = from;
                if (source[at].Text is "{" or ":")
                    for (int nested = 0; source[at].Text.Length != 0; at++)
                    {
                        // `Name: Type` is one type: a word, and its type arguments.
                        if (nested == 0 && source[from].Text == ":" && at > from + 1 && source[at].Text is not ("<" or ".") && source[at - 1].Text != ".") break;
                        nested += source[at].Text is "{" or "<" or "(" ? 1 : source[at].Text is "}" or ">" or ")" ? -1 : 0;
                        if (nested == 0 && source[from].Text == "{") { at++; break; }
                    }
                yield return (source[from - 1].Text, from, at);
                if (source[at].Text == "=") at += source[at + 1].Text == "-" ? 3 : 2;
                if (source[at].Text == ",") at++;
            }
        }

        // The places of the field types of one variant, as in a function's parameters, and the field names.
        private static (List<(int From, int To)> Formals, string[] Names) VariantFormals(Template template, string variant)
        {
            List<Token> source = template.Scope.Tokens;
            var (_, start, end) = TemplateVariants(template).FirstOrDefault(known => known.Name == variant);
            if (end == start) return ([], []);
            if (source[start].Text == ":") return ([(start + 1, end + 1)], [""]);
            List<(int From, int To)> fields = Slices(source, start, signature: true);
            return ([.. fields.Select(field => (field.From + 2, field.To + 1))], [.. fields.Select(field => source[field.From].Text)]);
        }

        // An argument such as `Poll.Pending`, which gets its type from the formal.
        private bool LeavesArgumentsOpen(int from, int to)
        {
            if (tokens[from + 1].Text != "." || !templates.TryGetValue(currentScope.Canonical(tokens[from].Text), out Template? template) ||
                template.Kind != TemplateKind.Enum || AfterVariant(from + 1) < to) return false;
            var (formals, _) = VariantFormals(template, tokens[from + 2].Text);
            return !template.Parameters.All(parameter => formals.Any(formal =>
                template.Scope.Tokens[formal.From..(formal.To - 1)].Any(token => token.Text == parameter)));
        }

        /// <summary>The enum a name selects in this unit; a declared name hides a built-in one.</summary>
        private EnumDeclaration? FindEnum(string name) =>
            enums.TryGetValue(currentScope.Canonical(name), out EnumDeclaration? own) ? own :
            !classes.ContainsKey(currentScope.Canonical(name)) && enums.TryGetValue(name, out EnumDeclaration? builtIn) ? builtIn : null;

        // Enums are read before other declarations, so actor state and message
        // types can name an enum that is declared later or in another unit.
        private void DiscoverEnums()
        {
            var found = new List<EnumDeclaration>();
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                for (int at = 0; at + 3 < tokens.Count; at++)
                {
                    if (tokens[at].Text != "define") continue;
                    int cursor = at + 1;
                    bool isPublic = at > 0 && tokens[at - 1].Text == "pub";
                    if (tokens[cursor].Text == "pub") { isPublic = true; cursor++; }
                    if (!AtEnumDeclaration(cursor) || tokens[cursor + 2].Text == "<") continue;
                    index = cursor + 1;
                    string name = Name();
                    var declared = new EnumDeclaration(scope.Canonical(name), scope.Unit.Identity, isPublic, scope, index);
                    if (name is "Ack" or "SendError" or "ActorTargets" or "ActorTargetsBuilder" or "ActorSlot" or "DeliveryReport" ||
                        !enums.TryAdd(declared.Key, declared)) throw Error("DUPLICATE", "enum name " + name);
                    found.Add(declared);
                }
            }
            foreach (EnumDeclaration declared in found) EnumType(declared);
        }

        private readonly Dictionary<string, int> enumSizes = new(StringComparer.Ordinal);

        // How many values one enum value stores: its tag, and the fields of every
        // variant with the enums inside them. An enum is a value type, so a few
        // layers that each name the one below twice would be larger than memory.
        private void EnumSize(EnumDeclaration declared)
        {
            int size = 1;
            foreach (var (_, type) in declared.Variants.SelectMany(variant => variant.Fields))
            {
                size += type.Enum ? enumSizes.GetValueOrDefault(EnumOf(type).Key, 1) : 1;
                if (size > MaximumEnumSize) throw TooManyEnumValues(declared);
            }
            enumSizes[declared.Key] = size;
        }

        private FormatException TooManyEnumValues(EnumDeclaration declared) =>
            Error("LIMIT", $"enum {SourceName(declared.Key)} stores more than {MaximumEnumSize} values, counting the enums inside it");

        private void ReadEnumVariants(EnumDeclaration declared)
        {
            bool braces = Take("{");
            if (!braces) Expect("as");
            string close = braces ? "}" : "end";
            var tags = new HashSet<string>(StringComparer.Ordinal);
            int fieldCount = 0;
            while (!Take(close))
            {
                string name = VariantName();
                var fields = new List<(string? Name, NominalType Type)>();
                NominalType FieldType()
                {
                    // Other actors are not known yet, and have no number to store.
                    NominalType type;
                    if (Take("ActorRef"))
                    {
                        Expect("<");
                        type = LocalActorReference(NominalName());
                        Expect(">");
                    }
                    else type = ReadSingleType();
                    // Whether an enum may own an object is checked once the classes are read.
                    if (type.Copy && !type.Scalar && !type.Enum && !IsMailActorReference(type) || type.Void)
                        throw Error("TYPE", "enum fields are int, double, bool, String, an enum, an object, an interface, an Array, an Option, a Result or the ActorRef of a general actor");
                    if (++fieldCount > MaximumEnumFields) throw Error("LIMIT", "enum fields");
                    return type;
                }
                if (Take("{"))
                {
                    while (!Take("}"))
                    {
                        string field = Name();
                        Expect(":");
                        if (fields.Any(known => known.Name == field)) throw Error("DUPLICATE", "enum field " + field);
                        fields.Add((field, FieldType()));
                        if (!Take(",") && Current.Text != "}") throw Error("SYNTAX", "enum fields are separated by commas");
                    }
                }
                else if (!braces && Take(":")) fields.Add((null, FieldType()));
                if (!braces && Take("="))
                {
                    if (!ReadInteger(Take("-"), out string? tag)) throw Error("TYPE", "enum tag must be an integer literal");
                    if (!tags.Add(tag!)) throw Error("DUPLICATE", "enum tag " + tag);
                }
                if (declared.Variants.Any(known => known.Name == name)) throw Error("DUPLICATE", "enum variant " + name);
                declared.Variants.Add(new EnumVariant(name, fields));
                if (declared.Variants.Count > 256) throw Error("LIMIT", "enum variants");
                if (!Take(",") && braces && Current.Text != close) throw Error("SYNTAX", "enum variants are separated by commas");
            }
            if (declared.Variants.Count == 0) throw Error("TYPE", "enum requires a variant");
        }

        // A variant may be called like one of Option or Result: `Reply.Ok`.
        private bool AtOutcomeName => Current.Text is "Some" or "None" or "Ok" or "Err";
        private string VariantName() => AtOutcomeName ? tokens[index++].Text :
            Current.Text is "do" or "done" ? throw Error("NAME", "E_RESERVED: expected an unreserved source identifier, and '" + Current.Text + "' is a reserved word") : Name();

        private void SkipEnumDeclaration()
        {
            Expect("enum"); Name();
            if (Current.Text == "<") while (Current.Text is not ("as" or "{")) index++;
            if (Take("as")) { while (!Take("end")) index++; return; }
            Expect("{");
            for (int nested = 1; nested != 0; index++)
                nested += Current.Text == "{" ? 1 : Current.Text == "}" ? -1 : 0;
        }

        // `Msg.Stop`, `Msg.Stop()`, `Msg.Count(7)` or `Msg.Run { id: 7 }`, after the enum name.
        // A constant is a state initializer: its fields are literals.
        // A variant takes a field that has an owner, as `Some(...)` does.
        private Value EnumLiteral(EnumDeclaration declared, bool constant = false, bool returned = false)
        {
            if (declared.Unit != currentScope.Unit.Identity && !declared.Public) throw Error("VISIBILITY", "private enum");
            Expect(".");
            string name = VariantName();
            int variant = declared.Variants.FindIndex(known => known.Name == name);
            if (variant < 0) throw Error("TYPE", "unknown enum variant " + name);
            var fields = declared.Variants[variant].Fields;
            var values = new List<string>();
            var supplied = new HashSet<int>();
            string Field(int at)
            {
                NominalType type = fields[at].Type;
                if (constant) return FieldDefault(type);
                if (returned) returnedAt = index;
                ParameterMode mode = type.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake;
                return CheckArgument(Expression(expected: type, argumentMode: mode), type, mode).Code;
            }
            if (fields.Count != 0 && fields[0].Name is null) { Expect("("); values.Add(EnumField(variant, 0) + " = " + Field(0)); supplied.Add(0); Expect(")"); }
            else if (fields.Count == 0) { if (Take("(")) Expect(")"); }
            else
            {
                Expect("{");
                while (!Take("}"))
                {
                    string field = Name();
                    Expect(":");
                    int at = -1;
                    for (int i = 0; i < fields.Count; i++) if (fields[i].Name == field) at = i;
                    if (at < 0) throw Error("TYPE", "unknown enum field " + field);
                    if (!supplied.Add(at)) throw Error("DUPLICATE", "enum field " + field);
                    // An object initializer keeps source evaluation order.
                    values.Add(EnumField(variant, at) + " = " + Field(at));
                    if (!Take(",") && Current.Text != "}") throw Error("SYNTAX", "enum fields are separated by commas");
                }
            }
            if (supplied.Count != fields.Count) throw Error("TYPE", $"enum variant {name} field count");
            if (Current.Text == "with" && clauses.TryGetValue((currentScope, index), out int afterClause)) index = afterClause;
            string code = $"new {EnumIdentifier(declared.Key)}({variant.ToString(CultureInfo.InvariantCulture)}L)";
            return new Value(EnumType(declared), declared.Owns ? Access.Owned : Access.Value,
                values.Count == 0 ? code : $"({code} {{ {string.Join(", ", values)} }})");
        }

        private readonly HashSet<EnumDeclaration> emittedEnums = [];
        private bool enumCellsEmitted;
        private void EmitEnums()
        {
            // Compiling a body can name new instances of a generic enum, so this runs again after it.
            foreach (EnumDeclaration declared in enums.Values.Where(emittedEnums.Add).ToArray())
            {
                string type = EnumIdentifier(declared.Key);
                if (declared.Owns)
                {
                    Line(0, $"internal sealed class {type}(long tag)");
                    Line(0, "{");
                    Line(1, "internal long Tag { get; } = tag;");
                    for (int at = 0; at < declared.Variants.Count; at++)
                        for (int place = 0; place < declared.Variants[at].Fields.Count; place++)
                            Line(1, $"internal {TypeCode(declared.Variants[at].Fields[place].Type)} {EnumField(at, place)} {{ get; init; }} = default!;");
                    Line(0, "}");
                    continue;
                }
                var fields = declared.Variants.SelectMany((variant, at) => variant.Fields.Select((field, place) =>
                    (Code: EnumField(at, place), field.Type, Variant: at))).ToArray();
                string saved = !SavesActorFrames ? "" : $" : {(declared.Plain ? "ISourceFrameTag" : "ISourceFrameCells")}<{type}>";
                Line(0, $"internal readonly record struct {type}(long Tag){saved}");
                Line(0, "{");
                if (SavesActorFrames) Line(1, $"public static string Definition => \"{Definition(new NominalType(EnumPrefix + declared.Key))}\";");
                if (SavesActorFrames && declared.Plain) Line(1, $"public static {type} FromTag(long tag) => new(tag);");
                foreach (var field in fields)
                    Line(1, $"internal {TypeCode(field.Type)} {field.Code} {{ get; init; }}{(field.Type == Text ? " = \"\";" : field.Type.ActorReference ? " = null!;" : "")}");
                if (fields.Any(field => field.Type == Double)) EmitDoubleEquality(type, fields.Select(field => (field.Code, field.Type)));
                if (!declared.Plain)
                {
                    Line(1, "internal void Write(StringBuilder cells)");
                    Line(1, "{");
                    Line(2, "GuestCells.Write(cells, Tag);");
                    foreach (var field in fields)
                        Line(2, $"if (Tag == {field.Variant}L) {WriteCell(field.Type, field.Code)}");
                    Line(1, "}");
                    Line(1, $"internal static {type} Read(ref ReadOnlySpan<char> cells)");
                    Line(1, "{");
                    Line(2, "long tag = GuestCells.ReadInt(ref cells);");
                    Line(2, "return tag switch");
                    Line(2, "{");
                    for (int at = 0; at < declared.Variants.Count; at++)
                    {
                        string parts = string.Join(", ", fields.Where(field => field.Variant == at).Select(field =>
                            field.Code + " = " + ReadCell(field.Type)));
                        Line(3, $"{at}L => new {type}(tag){(parts.Length == 0 ? "" : $" {{ {parts} }}")},");
                    }
                    Line(3, "_ => throw new InvalidOperationException(\"unknown enum value\")");
                    Line(2, "};");
                    Line(1, "}");
                    EmitCellsText(type);
                }
                Line(0, "}");
            }
            if (enumCellsEmitted || enums.Values.All(declared => declared.Owns || declared.Plain) && !SavesActorFrames && !storesOptions) return;
            enumCellsEmitted = true;
            // Four characters for a number; its length and the text for a String.
            output.AppendLine("""
                internal delegate T GuestCellReader<T>(ref ReadOnlySpan<char> cells);

                internal static class GuestCells
                {
                    internal static void Write(StringBuilder cells, long value) => cells.Append(Raw(new Span<long>(ref value)));
                    internal static Span<char> Raw(Span<long> values) =>
                        System.Runtime.InteropServices.MemoryMarshal.Cast<long, char>(values);
                    internal static void Write(StringBuilder cells, bool value) => Write(cells, value ? 1L : 0L);
                    internal static void Write(StringBuilder cells, string value)
                    {
                        Write(cells, (long)value.Length);
                        cells.Append(value);
                    }
                    internal static void Write(StringBuilder cells, string[] values)
                    {
                        Write(cells, (long)values.Length);
                        foreach (string value in values) Write(cells, value);
                    }
                    internal static string[] ReadTexts(ref ReadOnlySpan<char> cells)
                    {
                        var values = new string[checked((int)ReadInt(ref cells))];
                        for (int i = 0; i < values.Length; i++) values[i] = ReadText(ref cells);
                        return values;
                    }
                    internal static long ReadInt(ref ReadOnlySpan<char> cells)
                    {
                        long value = 0;
                        cells[..4].CopyTo(Raw(new Span<long>(ref value)));
                        cells = cells[4..];
                        return value;
                    }
                    internal static string ReadText(ref ReadOnlySpan<char> cells)
                    {
                        int length = checked((int)ReadInt(ref cells));
                        string value = cells[..length].ToString();
                        cells = cells[length..];
                        return value;
                    }
                }
                """);
            if (storesOptions) output.AppendLine("""

                internal static class GuestStateCells
                {
                    internal static string Encode<T>(T value, Action<StringBuilder, T> write)
                    {
                        var cells = new StringBuilder();
                        write(cells, value);
                        return cells.ToString();
                    }
                    internal static T Decode<T>(string text, GuestCellReader<T> read)
                    {
                        ReadOnlySpan<char> cells = text;
                        return read(ref cells);
                    }
                }
                """);
            if (!SavesActorFrames) return;
            output.AppendLine("""
                internal sealed partial class GuestArray<T>
                {
                    internal void Write(StringBuilder cells, Action<StringBuilder, T> write)
                    {
                        GuestCells.Write(cells, (long)items.Count);
                        if (items is List<long> numbers)
                            cells.Append(GuestCells.Raw(System.Runtime.InteropServices.CollectionsMarshal.AsSpan(numbers)));
                        else foreach (T item in items) write(cells, item);
                    }
                    internal static GuestArray<T> Read(ref ReadOnlySpan<char> cells, GuestCellReader<T> read)
                    {
                        int count = checked((int)GuestCells.ReadInt(ref cells));
                        var result = new GuestArray<T>();
                        if (result.items is List<long> numbers)
                        {
                            System.Runtime.InteropServices.CollectionsMarshal.SetCount(numbers, count);
                            Span<char> raw = GuestCells.Raw(System.Runtime.InteropServices.CollectionsMarshal.AsSpan(numbers));
                            cells[..raw.Length].CopyTo(raw);
                            cells = cells[raw.Length..];
                            return result;
                        }
                        result.items.EnsureCapacity(count);
                        for (int i = 0; i < count; i++) result.items.Add(read(ref cells));
                        return result;
                    }
                }

                internal sealed partial class GuestOption<T>
                {
                    internal void Write(StringBuilder cells, Action<StringBuilder, T> write)
                    {
                        GuestCells.Write(cells, present);
                        if (present) write(cells, value);
                    }
                    internal static GuestOption<T> Read(ref ReadOnlySpan<char> cells, GuestCellReader<T> read) =>
                        GuestCells.ReadInt(ref cells) != 0 ? Some(read(ref cells)) : None();
                }

                internal sealed partial class GuestResult<T, E>
                {
                    internal void Write(StringBuilder cells, Action<StringBuilder, T> ok, Action<StringBuilder, E> err)
                    {
                        GuestCells.Write(cells, (long)tag);
                        if (tag == 1) ok(cells, value); else if (tag == 2) err(cells, error);
                    }
                    internal static GuestResult<T, E> Read(ref ReadOnlySpan<char> cells, GuestCellReader<T> ok, GuestCellReader<E> err) =>
                        GuestCells.ReadInt(ref cells) switch
                        {
                            1 => Ok(ok(ref cells)),
                            2 => Err(err(ref cells)),
                            _ => new(0, default!, default!)
                        };
                }
                """);
        }

        // A failure that the runtime made: a number and a text.
        private static bool CodedError(NominalType type) => type == IoErrorValue || type == RequestErrorType || type == SendErrorType;

        private string WriteCell(NominalType type, string code) =>
            type.Void ? "" :
            type == Double ? $"GuestCells.Write(cells, {DoubleBits(code)});" :
            type == ErrorValue ? $"GuestCells.Write(cells, {code}.Parts());" :
            type == SendAckType ? $"GuestCells.Write(cells, {code}.Sequence);" :
            CodedError(type) ? $"GuestCells.Write(cells, {code}.Code); GuestCells.Write(cells, {code}.Message);" :
            InterfaceCells(type) is { } contract ? $"{contract}.Write(cells, {code});" :
            type.Option || type.Array || type.Tuple ? $"{code}.Write(cells, {CellWriter(type.Argument!)});" :
            type.Result ? $"{code}.Write(cells, {CellWriter(type.Argument!)}, {CellWriter(type.Error!)});" :
            type.Owned || type.Enum && !EnumOf(type).Plain ? $"{code}.Write(cells);"
            : $"GuestCells.Write(cells, {code}{(type.Enum ? ".Tag" : type.ActorReference ? ".Id" : "")});";

        private string ReadCell(NominalType type) =>
            type.Void ? "default" :
            type == Double ? DoubleOfBits("GuestCells.ReadInt(ref cells)") :
            type == ErrorValue ? "Ores.Net.Runtime.GuestError.OfParts(GuestCells.ReadTexts(ref cells))" :
            type == SendAckType ? "new SourceSendAck(GuestCells.ReadInt(ref cells))" :
            CodedError(type) ? $"new {TypeCode(type)}(GuestCells.ReadInt(ref cells), GuestCells.ReadText(ref cells))" :
            InterfaceCells(type) is { } contract ? $"{contract}.Read(ref cells)" :
            type.Option || type.Array || type.Tuple ? $"{TypeCode(type)}.Read(ref cells, {CellReader(type.Argument!)})" :
            type.Result ? $"{TypeCode(type)}.Read(ref cells, {CellReader(type.Argument!)}, {CellReader(type.Error!)})" :
            type.Owned || type.Enum && !EnumOf(type).Plain ? $"{TypeCode(type)}.Read(ref cells)"
            : type.Enum ? $"new {TypeCode(type)}(GuestCells.ReadInt(ref cells))"
            : type.ActorReference ? "SourceMailActorRef.OfId(GuestCells.ReadInt(ref cells))"
            : type == Text ? "GuestCells.ReadText(ref cells)"
            : "GuestCells.ReadInt(ref cells)" + (type == Bool ? " != 0" : "");

        private string CellWriter(NominalType type) => $"static (cells, value) => {{ {WriteCell(type, "value")} }}";
        private string CellReader(NominalType type) => $"static (ref ReadOnlySpan<char> cells) => {ReadCell(type)}";

        private void EmitCellsText(string type)
        {
            Line(1, "public string Encode() { var cells = new StringBuilder(); Write(cells); return cells.ToString(); }");
            Line(1, $"public static {type} Decode(string text) {{ ReadOnlySpan<char> cells = text; return Read(ref cells); }}");
        }

        // A value can be stored when it is a number, a String, an enum, a
        // reference to a general actor, an Error, or a tuple, Option, Result,
        // array or class of such values. A class that can contain itself cannot.
        // A value of an interface can, when every class that implements it can.
        private bool Storable(NominalType type) => type.Scalar || type.Enum || IsMailActorReference(type) ||
            type == ErrorValue || type == SendAckType || CodedError(type) ||
            (type.Option || type.Array || type.Tuple) && Storable(type.Argument!) ||
            type.Result && (type.Argument!.Void || Storable(type.Argument!)) && Storable(type.Error!) ||
            type is { Argument: null, Error: null } && classes.TryGetValue(type.Name, out Class? owner) && Storable(owner);

        private readonly Dictionary<string, bool> storable = new(StringComparer.Ordinal);
        private bool Storable(Class owner)
        {
            if (storable.TryGetValue(owner.Name, out bool known)) return known;
            storable.Add(owner.Name, false);
            return storable[owner.Name] = owner.Interface ? !HasGenericImplementer(owner) && Implementers(owner).All(Storable)
                : !owner.ActorState && !owner.NativeState && owner.Fields.All(field =>
                    field.Default != "default!" && Storable(field.Type));
        }

        // Reading runs no source constructor: the object already exists, and
        // only its place changes.
        private void EmitClassCells(Class owner)
        {
            string type = TypeIdentifier(owner.Name);
            Line(1, "internal void Write(StringBuilder cells)");
            Line(1, "{");
            foreach (Field field in owner.Fields) Line(2, WriteCell(field.Type, "this." + FieldIdentifier(field.Name)));
            Line(1, "}");
            Line(1, $"private {type}(ref ReadOnlySpan<char> cells)");
            Line(1, "{");
            foreach (Field field in owner.Fields) Line(2, $"this.{FieldIdentifier(field.Name)} = {ReadCell(field.Type)};");
            Line(1, "}");
            Line(1, $"internal static {type} Read(ref ReadOnlySpan<char> cells) => new(ref cells);");
            Line(1, $"public static string Definition => \"{Definition(new NominalType(owner.Name))}\";");
            EmitCellsText(type);
        }

        private static bool Matchable(NominalType type) => type.Enum || type.OwningEnum || type == Int || type == Bool || CopyableSum(type);

        // An Option or Result that holds only copyable values can be matched
        // without taking it, so a borrowed one can be matched too.
        private static bool CopyableSum(NominalType type) => (type.Option || type.Result) &&
            type.Argument!.Copy && (type.Error is null || type.Error.Copy);

        private Value EnumCaseMember(Value receiver, string member)
        {
            EnumDeclaration declared = EnumOf(receiver.Type);
            int variant = receiver.Type.Arity;
            var fields = declared.Variants[variant].Fields;
            for (int at = 0; at < fields.Count; at++)
                if (fields[at].Name == member)
                    return fields[at].Type.Copy ? new Value(fields[at].Type, Access.Value, receiver.Code + "." + EnumField(variant, at))
                        : new Value(fields[at].Type, Access.Borrow, receiver.Code + "." + EnumField(variant, at), receiver.Binding,
                            Path: receiver.Path + "." + member, ReturnedReadBorrow: receiver.ReturnedReadBorrow);
            throw Error("TYPE", "unknown enum field " + member);
        }

        /// <summary>Which values the arms read so far accept.</summary>
        private sealed class MatchCoverage
        {
            internal HashSet<string> Seen { get; } = new(StringComparer.Ordinal);
            internal bool Default { get; set; }
        }

        // Reads `on pattern [as name] [when guard] ->` and returns its C# condition.
        // The arms read the value through a name that holds it, and own what they
        // bind if the match takes it: `match take! tree`, or the result of a call.
        private string MatchPattern(Value matched, string subject, MatchCoverage coverage)
        {
            NominalType type = matched.Type;
            if (!Take("on")) Expect("is");
            if (coverage.Default) throw Error("MATCH", "the arm `on _` must come last");
            var tests = new List<string>();
            string? covered = null;
            string Capture(NominalType captured, string name, string code)
            {
                bool taken = captured.Owned && matched.Mode == Access.Owned;
                if (taken && captured.EnumCase)
                    throw Error("BORROW", "E_BORROW: `as` reads a value that is lent, and this match takes it; name the fields instead");
                Loan? loan = !captured.Owned || taken ? null : ReturnedOrLexicalLoan(matched,
                    matched.Binding ?? throw Error("BORROW", "E_BORROW: this match reads a value without an owner"), false);
                Binding bound = Bind(name, captured, owner: taken, mutable: false, loan: loan);
                return $"{code} is var {bound.Code}";
            }
            if (Take("_"))
            {
                if (type.Enum || type.OwningEnum ? coverage.Seen.Count == EnumOf(type).Variants.Count : type != Int && coverage.Seen.Count == 2)
                    throw Error("MATCH", "the arm `on _` can never run");
            }
            else if (type.Option || type.Result)
            {
                (string Case, string Test, string Read, NominalType? Payload)[] cases = type.Option
                    ? [("Some", "IsSome", "Peek", type.Argument), ("None", "IsNone", "", null)]
                    : [("Ok", "IsOk", "Peek", type.Argument), ("Err", "IsErr", "PeekErr", type.Error)];
                int at = Array.FindIndex(cases, known => known.Case == Current.Text);
                if (at < 0) throw Error("TYPE", "pattern does not match " + DescribeType(type));
                index++;
                covered = cases[at].Case;
                tests.Add($"{subject}.{cases[at].Test}()");
                if (Take("("))
                {
                    if (cases[at].Payload is not { } payload) throw Error("MATCH", "None has no value to bind");
                    if (payload.Void && Current.Text != "_") throw Error("MATCH", "this arm has no value to bind");
                    if (!Take("_")) tests.Add(Capture(payload, Name(), $"{subject}.{cases[at].Read}()"));
                    Expect(")");
                }
            }
            else if (!type.Enum && !type.OwningEnum)
            {
                covered = type == Bool ? Take("true") ? "true" : Take("false") ? "false" : null :
                    ReadInteger(Take("-"), out string? number) ? number : null;
                if (covered is null) throw Error("TYPE", "pattern does not match " + DescribeType(type));
                tests.Add($"{subject} == {covered}");
            }
            else
            {
                EnumDeclaration declared = EnumOf(type);
                string name = AtOutcomeName ? VariantName() : QualifierOrName();
                // A pattern may name a generic enum with or without its type arguments.
                string generic = instanceOf.GetValueOrDefault(declared.Key, "");
                void Instance(string named)
                {
                    if (Current.Text == "<" && GenericEnumType(named) != type) throw Error("TYPE", "pattern names another enum");
                }
                if (Current.Text == "<" && currentScope.Canonical(name) == generic) Instance(generic);
                while (Take("."))
                {
                    if (currentScope.Imports.TryGetValue(name, out ResolvedSourceImport? imported) && imported.Import.Qualifies)
                    {
                        name = Name();
                        string named = sourceByIdentity[imported.TargetIdentity].Canonical(name);
                        if (named != declared.Key && named != generic) throw Error("TYPE", "pattern names another enum");
                        if (named == generic) Instance(generic);
                        Expect(".");
                    }
                    else if (currentScope.Canonical(name) != generic && FindEnum(name) != declared) throw Error("TYPE", "pattern names another enum");
                    name = VariantName();
                }
                int variant = declared.Variants.FindIndex(known => known.Name == name);
                if (variant < 0) throw Error("MATCH", "unknown enum variant " + name);
                covered = name;
                tests.Add($"{subject}.Tag == {variant.ToString(CultureInfo.InvariantCulture)}L");
                var fields = declared.Variants[variant].Fields;
                void Field(string? field, string binder)
                {
                    for (int at = 0; at < fields.Count; at++)
                        if (fields[at].Name == field) { tests.Add(Capture(fields[at].Type, binder, $"{subject}.{EnumField(variant, at)}")); return; }
                    throw Error("TYPE", "unknown field in pattern " + binder);
                }
                if (Take("{"))
                {
                    while (!Take("}"))
                    {
                        string field = Name();
                        Field(field, field);
                        if (!Take(",") && Current.Text != "}") throw Error("SYNTAX", "pattern fields are separated by commas");
                    }
                }
                else if (Take("(")) { Field(null, Name()); Expect(")"); }
                if (Take("as"))
                    tests.Add(Capture(new NominalType((declared.Owns ? OwningCasePrefix : CasePrefix) + declared.Key, Arity: variant), Name(), subject));
            }
            bool guarded = Take("when") || Take("if");
            if (guarded)
            {
                if (covered is null) throw Error("MATCH", "the arm `on _` has no guard");
                conditionalDepth++;
                Binding[] held = [.. scopes.SelectMany(scope => scope.Values).Where(binding => binding.Live)];
                Value guard = Expression();
                if (held.FirstOrDefault(binding => !binding.Live) is { } moved)
                    throw Error("OWNERSHIP", $"a guard cannot take {moved.Name}, because a later arm may need it");
                conditionalDepth--;
                RequireType(guard, Bool);
                tests.Add($"({guard.Code})");
            }
            // A guarded arm may not run, so it covers nothing.
            if (covered is null) coverage.Default = true;
            else if (coverage.Seen.Contains(covered) || !guarded && !coverage.Seen.Add(covered)) throw Error("DUPLICATE", "match arm " + covered);
            Expect("->");
            return tests.Count == 0 ? "true" : string.Join(" && ", tests);
        }

        private void RequireExhaustive(NominalType type, MatchCoverage coverage)
        {
            bool named = type.Enum || type.OwningEnum;
            if (!coverage.Default && !(named && coverage.Seen.Count == EnumOf(type).Variants.Count ||
                !named && type != Int && coverage.Seen.Count == 2))
                throw Error("EXHAUSTIVE", "match must cover every value or end with `on _`");
        }

        private const string UnreachedArm = "throw new InvalidOperationException(\"no match arm accepted the value\")";

        private bool ReadEnumMatch(Value subject, int indentation)
        {
            EnsureReadable(subject);
            Expect("over");
            borrowObserver?.Unavailable("match ownership requires its typed arm graph");
            string local = "__match_" + nextBinding++;
            Line(indentation, $"var {local} = {subject.Code};");
            var before = LiveBindings();
            Dictionary<Binding, BindingLiveness>? merged = null;
            var coverage = new MatchCoverage();
            var initialized = new HashSet<string>(localActorInitialized, StringComparer.Ordinal);
            HashSet<string>? joined = null;
            bool allReturn = true, first = true;
            while (Current.Text is "on" or "is")
            {
                Restore(before);
                SetInitialized(initialized);
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                string condition = MatchPattern(subject, local, coverage);
                Expect("{");
                Line(indentation, $"{(first ? "if" : "else if")} ({condition})");
                Line(indentation, "{");
                first = false;
                bool returns = Statements(indentation + 1, "}");
                Expect("}"); LeaveScope(); Line(indentation, "}");
                Take(",");
                if (returns) continue;
                allReturn = false;
                JoinInitialized(ref joined);
                var after = LiveBindings();
                if (merged is null) merged = after;
                else { Join(merged, after); merged = LiveBindings(); }
            }
            Expect("end"); Take(";");
            RequireExhaustive(subject.Type, coverage);
            Line(indentation, "else " + UnreachedArm + ";");
            Restore(merged ?? before);
            if (joined is not null) SetInitialized(joined);
            return allReturn;
        }

        // `match value over on A -> expression, ... end`, after `match`.
        private Value ReadMatchExpression(bool returned)
        {
            borrowObserver?.Unavailable("match ownership requires its typed arm graph");
            NominalType? result = expectedExpression;
            if (Take("<")) { result = ReadType(); Expect(">"); }
            Value subject = Expression();
            EnsureReadable(subject);
            if (!Matchable(subject.Type) && !((subject.Type.Option || subject.Type.Result) && EnumOwns(subject.Type)))
                throw Error("MATCH", "a match expression reads an int, a bool, an enum, or an Option or Result of values that an arm can own");
            Expect("over");
            string local = "__match_" + nextBinding++;
            var before = LiveBindings();
            Dictionary<Binding, BindingLiveness>? merged = null;
            var coverage = new MatchCoverage();
            var arms = new StringBuilder();
            Value? shape = null;
            conditionalDepth++;
            while (Current.Text is "on" or "is")
            {
                Restore(before);
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                string condition = MatchPattern(subject, local, coverage);
                if (returned) returnedAt = index;
                Value value = Expression(expected: result);
                RequireRetainableValue(value);
                result ??= value.Type;
                RequireType(value, result);
                if (value.Type.Owned && value.Mode != Access.Owned) throw Error("OWNERSHIP", "a match arm must give a copy or a new value");
                shape ??= value;
                arms.Append(CultureInfo.InvariantCulture, $"{condition} ? {value.Code} : ");
                LeaveScope();
                Take(",");
                var after = LiveBindings();
                if (merged is null) merged = after;
                else { Join(merged, after); merged = LiveBindings(); }
            }
            conditionalDepth--;
            Expect("end");
            RequireExhaustive(subject.Type, coverage);
            Restore(merged ?? before);
            if (shape!.Type.Void) throw Error("TYPE", "a match expression needs a value; use `do match` for effects");
            return new Value(result!, result!.Owned ? Access.Owned : Access.Value,
                $"({subject.Code} is var {local} ? {arms}{UnreachedArm} : {UnreachedArm})", Writable: result.Owned && !result.Shared);
        }

        // `if a then x elif b then y else z fi` as a value.
        private Value ReadConditionalValue(bool negated = false, bool returned = false)
        {
            borrowObserver?.Unavailable("conditional expression requires typed result ownership join");
            NominalType? result = expectedExpression;
            Value test = Expression(expected: Bool);
            RequireType(test, Bool);
            Expect("then");
            conditionalDepth++;
            var before = LiveBindings();
            Value yes = ConditionalArm(result, returned);
            var after = LiveBindings();
            Restore(before);
            Value no;
            if (Take("elif")) no = ReadConditionalValue(returned: returned);
            else
            {
                if (!Take("else")) throw Error("TYPE", "an if value needs an else part");
                no = ConditionalArm(result ?? yes.Type, returned);
                Expect("fi");
            }
            conditionalDepth--;
            RequireType(no, yes.Type);
            if (yes.Type.Void || yes.Type.Owned && (yes.Mode != Access.Owned || no.Mode != Access.Owned))
                throw Error("OWNERSHIP", "the parts of an if value must give a copy or a new value");
            Join(after, LiveBindings());
            // One part can be a Task that the runtime made, and the other a receipt.
            string shared = yes.Type is { Future: true, Argument.Void: true } ? $"({TypeCode(yes.Type)})" : "";
            return new Value(yes.Type, yes.Type.Owned ? Access.Owned : Access.Value, $"({(negated ? "!" : "")}({test.Code}) ? {shared}{yes.Code} : {shared}{no.Code})",
                Writable: yes.Type.Owned && !yes.Type.Shared);
        }

        // An arm holds immutable bindings and expressions, separated by `;` or `,`. Its last
        // expression is the value, and a `;` after that changes nothing (atto-spec chapter 27).
        private Value ConditionalArm(NominalType? expected, bool returned)
        {
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            var before = new StringBuilder();
            int open = 0;
            void Bound(string value, string pattern)
            {
                before.Append(CultureInfo.InvariantCulture, $"({value} is var {pattern} ? ");
                open++;
            }
            while (true)
            {
                if (Current.Text is "const" or "val")
                {
                    var (type, local, code) = LocalParts();
                    Bound($"(({type})({code}))", local);
                    continue;
                }
                if (returned) returnedAt = index;
                Value value = Expression(expected: expected);
                bool comma = Take(",");
                if (!comma) Take(";");
                if (Current.Text is "elif" or "else" or "fi")
                {
                    if (comma) throw Error("TYPE", "a value must follow the comma in this if arm");
                    RequireUsed(scopes[^1].Values);
                    LeaveScope();
                    return open == 0 ? value : value with
                    {
                        Code = before + value.Code + string.Concat(Enumerable.Repeat($" : {UnreachedArm})", open)),
                    };
                }
                if (value.Type.Void || MustUse(value.Type) is not null)
                    throw Error("TYPE", "only a plain value can be discarded in an if value; use `do if` for effects");
                Bound($"({value.Code})", "_");
            }
        }

        private void SetInitialized(HashSet<string> fields)
        {
            localActorInitialized.Clear();
            localActorInitialized.UnionWith(fields);
        }

        private void JoinInitialized(ref HashSet<string>? joined)
        {
            if (joined is null) joined = new(localActorInitialized, StringComparer.Ordinal);
            else joined.IntersectWith(localActorInitialized);
        }

        // Where a statement stops being evaluated exactly once: match arms,
        // conditional operands and loop headers.
        private int conditionalDepth;
        // Counts calls and other evaluated effects of the current statement.
        private int evaluatedEffects, hoistedEffects, statementIndentation, statementStart;

        private bool AtEarlyReturn() => Current.Text == "?" && index + 1 < tokens.Count && tokens[index + 1].Text is
            ";" or ")" or "," or "." or "]" or "}" or "+" or "*" or "/" or "<" or ">" or "<=" or ">=" or "==" or "!=" or
            "eq" or "neq" or "&&" or "||" or "over" or "end" or "do" or "then" or "?" or ":";

        // Postfix `?`: the check runs before the statement that contains it.
        private Value EarlyReturn(Value operand, int effectsBefore)
        {
            Expect("?");
            borrowObserver?.Unavailable("early return requires its typed result edge");
            NominalType type = operand.Type, returned = method!.Result;
            if (!type.Result && !type.Option) throw Error("TYPE", "postfix ? requires a Result or Option");
            if (inStateGuard || returned.Option != type.Option || returned.Result != type.Result || type.Result && returned.Error != type.Error)
                throw Error("TYPE", "postfix ? requires a callable that returns the same error type");
            if (conditionalDepth != 0 || effectsBefore != hoistedEffects)
                throw Error("EFFECT", "bind the result of this postfix ? to a local first");
            operand = ConsumeIntrinsicReceiver(operand);
            RequireUsedBeforeReturn();
            string local = "__early_" + nextBinding++;
            Line(statementIndentation, $"var {local} = {operand.Code};");
            Line(statementIndentation, type.Result
                ? $"if ({local}.IsErr()) return {TypeCode(returned)}.Err({local}.UnwrapErr());"
                : $"if ({local}.IsNone()) return {TypeCode(returned)}.None();");
            hoistedEffects = evaluatedEffects;
            NominalType payload = type.Argument!;
            if (payload.Void) return new Value(Void, Access.Value, $"_ = {local}.Unwrap()");
            return new Value(payload, payload.Copy ? Access.Value : Access.Owned, local + ".Unwrap()",
                Writable: payload.Owned && !payload.Shared);
        }
    }
}

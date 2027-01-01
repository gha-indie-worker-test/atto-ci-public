using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // Nominal enums: `define enum Msg { Run { id: int }, Stop }`, qualified
        // construction, equality, and exhaustive `match ... over on ...`. An
        // enum value is an immutable copy; it becomes one readonly struct.
        private const string EnumPrefix = "Enum:", CasePrefix = "EnumCase:";
        private const int MaximumEnumFields = 31;
        private const int MaximumEnumSize = 1024;
        private sealed record EnumVariant(string Name, IReadOnlyList<(string? Name, NominalType Type)> Fields);
        private sealed class EnumDeclaration(string key, string unit, bool isPublic)
        {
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
            tokens[at + 2].Text is "{" or "as";

        /// <summary>The enum a name selects in this unit; a declared name hides a built-in one.</summary>
        private EnumDeclaration? FindEnum(string name) =>
            enums.TryGetValue(currentScope.Canonical(name), out EnumDeclaration? own) ? own :
            !classes.ContainsKey(currentScope.Canonical(name)) && enums.TryGetValue(name, out EnumDeclaration? builtIn) ? builtIn : null;

        // Enums are read before other declarations, so actor state and message
        // types can name an enum that is declared later or in another unit.
        private void DiscoverEnums()
        {
            var found = new List<(SourceScope Scope, int At, EnumDeclaration Declared)>();
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                for (int at = 0; at + 3 < tokens.Count; at++)
                {
                    if (tokens[at].Text != "define") continue;
                    int cursor = at + 1;
                    bool isPublic = at > 0 && tokens[at - 1].Text == "pub";
                    if (tokens[cursor].Text == "pub") { isPublic = true; cursor++; }
                    if (!AtEnumDeclaration(cursor)) continue;
                    index = cursor + 1;
                    string name = Name();
                    var declared = new EnumDeclaration(scope.Canonical(name), scope.Unit.Identity, isPublic);
                    if (name is "Ack" or "SendError" or "ActorTargets" or "ActorTargetsBuilder" or "ActorSlot" or "DeliveryReport" ||
                        !enums.TryAdd(declared.Key, declared)) throw Error("DUPLICATE", "enum name " + name);
                    found.Add((scope, index, declared));
                }
            }
            foreach (var (scope, at, declared) in found)
            {
                SwitchScope(scope, at);
                ReadEnumVariants(declared);
            }
            foreach (var (scope, at, declared) in found)
            {
                SwitchScope(scope, at);
                EnumSize(declared, []);
            }
        }

        private readonly Dictionary<string, int> enumSizes = new(StringComparer.Ordinal);

        // How many values one enum value stores: its tag, and the fields of every
        // variant with the enums inside them. An enum is a value type, so a few
        // layers that each name the one below twice would be larger than memory.
        private int EnumSize(EnumDeclaration declared, HashSet<string> outer)
        {
            if (enumSizes.TryGetValue(declared.Key, out int known)) return known;
            if (!outer.Add(declared.Key)) throw Error("TYPE", "an enum cannot contain itself");
            int size = 1;
            foreach (var (_, type) in declared.Variants.SelectMany(variant => variant.Fields))
            {
                if (outer.Count <= MaximumEnumSize) size += type.Enum ? EnumSize(EnumOf(type), outer) : 1;
                if (outer.Count > MaximumEnumSize || size > MaximumEnumSize)
                    throw Error("LIMIT", $"enum {SourceName(declared.Key)} stores more than {MaximumEnumSize} values, counting the enums inside it");
            }
            outer.Remove(declared.Key);
            return enumSizes[declared.Key] = size;
        }

        private void ReadEnumVariants(EnumDeclaration declared)
        {
            bool braces = Take("{");
            if (!braces) Expect("as");
            string close = braces ? "}" : "end";
            var tags = new HashSet<string>(StringComparer.Ordinal);
            int fieldCount = 0;
            while (!Take(close))
            {
                string name = Name();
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
                    if (!type.Scalar && !type.Enum && !IsMailActorReference(type) || ++fieldCount > MaximumEnumFields)
                        throw Error("TYPE", "enum fields are int, bool, String, another enum or the ActorRef of a general actor");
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

        private void SkipEnumDeclaration()
        {
            Expect("enum"); Name();
            if (Take("as")) { while (!Take("end")) index++; return; }
            Expect("{");
            for (int nested = 1; nested != 0; index++)
                nested += Current.Text == "{" ? 1 : Current.Text == "}" ? -1 : 0;
        }

        // `Msg.Stop`, `Msg.Stop()`, `Msg.Count(7)` or `Msg.Run { id: 7 }`, after the enum name.
        // A constant is a state initializer: its fields are literals.
        private Value EnumLiteral(EnumDeclaration declared, bool constant = false)
        {
            if (declared.Unit != currentScope.Unit.Identity && !declared.Public) throw Error("VISIBILITY", "private enum");
            Expect(".");
            string name = Name();
            int variant = declared.Variants.FindIndex(known => known.Name == name);
            if (variant < 0) throw Error("TYPE", "unknown enum variant " + name);
            var fields = declared.Variants[variant].Fields;
            var values = new List<string>();
            var supplied = new HashSet<int>();
            string Field(int at)
            {
                NominalType type = fields[at].Type;
                if (constant) return FieldDefault(type);
                Value value = Expression(expected: type);
                RequireType(value, type);
                return value.Code;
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
            string code = $"new {EnumIdentifier(declared.Key)}({variant.ToString(CultureInfo.InvariantCulture)}L)";
            return new Value(new NominalType(EnumPrefix + declared.Key), Access.Value,
                values.Count == 0 ? code : $"({code} {{ {string.Join(", ", values)} }})");
        }

        private void EmitEnums()
        {
            foreach (EnumDeclaration declared in enums.Values)
            {
                string type = EnumIdentifier(declared.Key);
                var fields = declared.Variants.SelectMany((variant, at) => variant.Fields.Select((field, place) =>
                    (Code: EnumField(at, place), field.Type, Variant: at))).ToArray();
                string saved = !SavesActorFrames ? "" : $" : {(declared.Plain ? "ISourceFrameTag" : "ISourceFrameCells")}<{type}>";
                Line(0, $"internal readonly record struct {type}(long Tag){saved}");
                Line(0, "{");
                if (SavesActorFrames) Line(1, $"public static string Definition => \"{Definition(new NominalType(EnumPrefix + declared.Key))}\";");
                if (SavesActorFrames && declared.Plain) Line(1, $"public static {type} FromTag(long tag) => new(tag);");
                foreach (var field in fields)
                    Line(1, $"internal {TypeCode(field.Type)} {field.Code} {{ get; init; }}{(field.Type == Text ? " = \"\";" : field.Type.ActorReference ? " = null!;" : "")}");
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
            if (enums.Values.All(declared => declared.Plain) && !SavesActorFrames) return;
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

        private static bool Matchable(NominalType type) => type.Enum || type == Int || type == Bool || CopyableSum(type);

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
                    return new Value(fields[at].Type, Access.Value, receiver.Code + "." + EnumField(variant, at));
            throw Error("TYPE", "unknown enum field " + member);
        }

        /// <summary>Which values the arms read so far accept.</summary>
        private sealed class MatchCoverage
        {
            internal HashSet<string> Seen { get; } = new(StringComparer.Ordinal);
            internal bool Default { get; set; }
        }

        // Reads `on pattern [as name] [when guard] ->` and returns its C# condition.
        private string MatchPattern(NominalType type, string subject, MatchCoverage coverage)
        {
            if (!Take("on")) Expect("is");
            if (coverage.Default) throw Error("MATCH", "the arm `on _` must come last");
            var tests = new List<string>();
            string? covered = null;
            string Capture(NominalType captured, string name, string code)
            {
                Binding bound = Bind(name, captured, owner: false, mutable: false);
                return $"{code} is var {bound.Code}";
            }
            if (Take("_"))
            {
                if (type.Enum ? coverage.Seen.Count == EnumOf(type).Variants.Count : type != Int && coverage.Seen.Count == 2)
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
                    if (!Take("_")) tests.Add(Capture(payload, Name(), $"{subject}.{cases[at].Read}()"));
                    Expect(")");
                }
            }
            else if (!type.Enum)
            {
                covered = type == Bool ? Take("true") ? "true" : Take("false") ? "false" : null :
                    ReadInteger(Take("-"), out string? number) ? number : null;
                if (covered is null) throw Error("TYPE", "pattern does not match " + DescribeType(type));
                tests.Add($"{subject} == {covered}");
            }
            else
            {
                EnumDeclaration declared = EnumOf(type);
                string name = QualifierOrName();
                while (Take("."))
                {
                    if (currentScope.Imports.TryGetValue(name, out ResolvedSourceImport? imported) && imported.Import.Qualifies)
                    {
                        name = Name();
                        if (sourceByIdentity[imported.TargetIdentity].Canonical(name) != declared.Key) throw Error("TYPE", "pattern names another enum");
                        Expect(".");
                    }
                    else if (FindEnum(name) != declared) throw Error("TYPE", "pattern names another enum");
                    name = Name();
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
                    tests.Add(Capture(new NominalType(CasePrefix + declared.Key, Arity: variant), Name(), subject));
            }
            bool guarded = Take("when") || Take("if");
            if (guarded)
            {
                if (covered is null) throw Error("MATCH", "the arm `on _` has no guard");
                conditionalDepth++;
                Value guard = Expression();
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
            if (!coverage.Default && !(type.Enum && coverage.Seen.Count == EnumOf(type).Variants.Count ||
                !type.Enum && type != Int && coverage.Seen.Count == 2))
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
                string condition = MatchPattern(subject.Type, local, coverage);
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
            if (!Matchable(subject.Type)) throw Error("MATCH", "a match expression reads an int, a bool, an enum, or an Option or Result of copyable values");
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
                string condition = MatchPattern(subject.Type, local, coverage);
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
            if (returned) returnedAt = index;
            Value yes = Expression(expected: result);
            var after = LiveBindings();
            Restore(before);
            Value no;
            if (Take("elif")) no = ReadConditionalValue(returned: returned);
            else
            {
                if (!Take("else")) throw Error("TYPE", "an if value needs an else part");
                if (returned) returnedAt = index;
                no = Expression(expected: result ?? yes.Type);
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

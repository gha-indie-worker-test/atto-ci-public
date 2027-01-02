namespace Ores.Net.Compiler;

// `InvertedArray<T>` keeps the objects of a class in columns, one array per field
// (atto-spec chapter 27). Source code works on a stored row as on an object.
//
// For a class Point this emits two more C# types. `Columns_Point` holds the arrays.
// `Class_row_of_Point` is a struct of the store and an index, and has Point's fields
// and methods. The methods are compiled again from the same source, so `self.x`
// reads a column. A function that borrows a Point gets a second overload for a row
// when a call passes one.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // No source class can have this name: a canonical name starts with `u` and a number.
        private const string RowPrefix = "row_of_";

        /// <summary>How a stored row, or a field of one, was reached.</summary>
        private sealed record RowPlace(string Code, string? Store = null, string? Index = null, string? Field = null);

        // Classes declared `inverted`. A generic one is listed without its type arguments.
        private readonly HashSet<string> invertedNames = new(StringComparer.Ordinal);
        // Classes that some InvertedArray stores, in the order they are emitted.
        private readonly List<string> stores = [];
        private readonly Dictionary<(string Callable, int Body, string Rows), Method> rowVariants = [];

        private bool UsesColumns => sourceScopes.Any(scope => scope.Tokens.Any(token => token.Text == "InvertedArray"));
        private bool IsInverted(string name) => invertedNames.Contains(instanceOf.GetValueOrDefault(name) ?? name);
        private static string StoreIdentifier(string name) => "Columns_" + name;
        private static string ColumnIdentifier(string name) => "Column_" + name;

        private static NominalType ElementOf(NominalType type) => type.Row ? new NominalType(type.Name[RowPrefix.Length..]) : type;
        private static bool SameOwner(string? first, string second) => first == second ||
            first is not null && ElementOf(new NominalType(first)).Name == ElementOf(new NominalType(second)).Name;

        private FormatException RowEscapes(string reason) => Error("INVERTED", reason + "; pass snapshot()");

        // `inverted` in front of `class`.
        private void ReadInverted(bool isPublic)
        {
            if (Current.Text == "actor")
                throw Error("INVERTED", "`inverted` applies to a class; an actor keeps columns in an InvertedArray<T> it owns");
            if (Current.Text is not ("class" or "struct")) throw Error("INVERTED", "`inverted` must be followed by class or struct");
            invertedNames.Add(currentScope.Canonical(tokens[index + 1].Text));
            if (Current.Text == "struct") ReadStruct(isPublic);
            else ReadClass(isPublic);
        }

        private void RequireColumns(Class owner)
        {
            string name = PlainName(owner.Name);
            if (owner.Fields.Count == 0) throw Error("INVERTED", name + " has no fields");
            foreach (Field field in owner.Fields)
                if (!field.Type.Scalar && !(field.Type.Enum && EnumOf(field.Type).Plain) || field.Default is "default!" or "null!")
                    throw Error("INVERTED", $"field {field.Name} of {name} cannot be a column; columns hold int, double, bool, String or a plain enum");
        }

        private void ValidateStore(NominalType type)
        {
            NominalType element = type.Argument!;
            if (element.Argument is not null || !classes.TryGetValue(element.Name, out Class? owner) || owner.Interface || owner.RowOf is not null)
                throw Error("INVERTED", "InvertedArray stores the fields of a class, not " + DescribeType(element));
            ValidateType(element);
            RequireColumns(owner);
            if (!stores.Contains(owner.Name)) stores.Add(owner.Name);
        }

        private void RefuseInvertedRows(NominalType array)
        {
            if (array.Argument is { Argument: null } element && IsInverted(element.Name))
                throw Error("INVERTED", $"{PlainName(element.Name)} is stored in columns; write InvertedArray<{PlainName(element.Name)}>, not Array<{PlainName(element.Name)}>");
        }

        // The class of a stored row: the fields and methods of its element.
        private NominalType RowType(NominalType element)
        {
            string name = RowPrefix + element.Name;
            if (classes.ContainsKey(name)) return new NominalType(name);
            Class source = classes[element.Name];
            var row = new Class(name, source.Unit, source.Public) { TypeArguments = source.TypeArguments, RowOf = source.Name, Struct = source.Struct };
            row.Fields.AddRange(source.Fields);
            foreach (var (member, overloads) in source.Methods)
                row.Methods.Add(member, [.. overloads.Select(method => method with { Owner = name, Original = method })]);
            classes.Add(name, row);
            return new NominalType(name);
        }

        // `InvertedArray<T>.with_capacity(n)`.
        private Value StoreWithCapacity()
        {
            NominalType type = ReadType();
            ValidateType(type);
            Expect("."); Expect("with_capacity"); Expect("(");
            Value capacity = Expression(expected: Int);
            RequireType(capacity, Int);
            Expect(")");
            return new Value(type, Access.Owned, $"new {TypeCode(type)}({capacity.Code})", Writable: true);
        }

        private Value RowAt(Value store, string at, bool projection)
        {
            if (store.Mode == Access.Owned || store.Binding is null)
                throw Error("INVERTED", "a row of a temporary InvertedArray cannot be borrowed; give the array a name");
            borrowObserver?.Unavailable("a stored row requires its column place graph");
            EnsureReadable(store);
            string code = $"{store.Code}.At({at})";
            return new Value(RowType(store.Type.Argument!), Access.Borrow, code, store.Binding, projection && store.Writable,
                Path: store.Path + "[]", ReturnedReadBorrow: store.ReturnedReadBorrow, Row: new RowPlace(code, store.Code, at));
        }

        private Value RowField(Value row, string member)
        {
            Class owner = classes[row.Type.Name];
            Field? field = owner.Fields.Find(candidate => candidate.Name == member);
            if (field is null || !field.Public && !SameOwner(method!.Owner, owner.Name) && !SeesPrivateFields(owner))
                throw Error("VISIBILITY", "unknown or private field " + member);
            return new Value(field.Type, field.Type.Scalar ? Access.Value : Access.Borrow, $"{row.Code}.{FieldIdentifier(member)}",
                row.Binding, Rebind: row.Writable && field.Rebind, Path: row.Path + "." + member,
                ReturnedReadBorrow: row.ReturnedReadBorrow, Row: new RowPlace(row.Code, Field: member));
        }

        private Value RowMember(Value row, string member)
        {
            if (member != "snapshot" || Current.Text != "(" || classes[row.Type.Name].Methods.ContainsKey(member)) return RowField(row, member);
            Expect("("); Expect(")");
            return Snapshot(row);
        }

        private Value Snapshot(Value row)
        {
            EnsureReadable(row);
            return new Value(ElementOf(row.Type), Access.Owned, row.Code + ".Snapshot()", Writable: true);
        }

        private Value StoreMember(Value store, string member)
        {
            borrowObserver?.Unavailable("an InvertedArray operation requires its column place graph");
            NominalType element = store.Type.Argument!;
            Class owner = classes[element.Name];
            if (member == "size")
            {
                EnsureReadable(store);
                return new Value(Int, Access.Value, store.Code + ".Size");
            }
            if (Current.Text != "(") throw Error("INVERTED", "unsupported InvertedArray operation " + member);
            int arity = CallArity();
            string At()
            {
                Expect("(");
                Value at = Expression(expected: Int);
                RequireType(at, Int);
                return at.Code;
            }
            switch (member, arity)
            {
                case ("push" or "add", _):
                {
                    EnsureWritable(store);
                    bool whole = arity == 1 && (owner.Fields.Count != 1 || owner.Constructors.Count != 0 || tokens[index + 1].Text is "new" or "take!" || tokens[index + 2].Text == "{");
                    if (!whole && (owner.Constructors.Count != 0 || arity != owner.Fields.Count))
                        throw Error("INVERTED", $"{member} expects one {PlainName(owner.Name)} or its {owner.Fields.Count} field values");
                    if (!whole && owner.Fields.Find(field => !field.Public && !SameOwner(method!.Owner, owner.Name) && !SeesPrivateFields(owner)) is { } hidden)
                        throw Error("VISIBILITY", "unknown or private field " + hidden.Name);
                    // The values are read before the store changes, so they may come from it.
                    string added = Arguments(whole ? [new Parameter("value", element, ParameterMode.ImplicitTake)]
                        : [.. owner.Fields.Select(field => new Parameter(field.Name, field.Type, ParameterMode.Value))], store);
                    return new Value(Void, Access.Value, $"{store.Code}.Add({added})");
                }
                case ("get", 1):
                {
                    string at = At();
                    Expect(")");
                    return RowAt(store, at, projection: false);
                }
                case ("get", 2):
                {
                    string at = At();
                    Expect(",");
                    Value read = RowField(RowAt(store, at, projection: false), Name());
                    Expect(")");
                    return read;
                }
                case ("set", 2):
                {
                    string at = At();
                    Expect(",");
                    return ReplaceRow(RowAt(store, at, projection: true), ")");
                }
                case ("set", 3):
                {
                    string at = At();
                    Expect(",");
                    Value place = RowField(RowAt(store, at, projection: true), Name());
                    Expect(",");
                    if (!place.Rebind) throw Error("OWNERSHIP", "assignment requires a rebindable place");
                    EnsureWritable(store);
                    int from = index;
                    Value value = CheckArgument(Expression(expected: place.Type), place.Type, ParameterMode.Value);
                    Expect(")");
                    return new Value(Void, Access.Value, SetRowField(place, value, from));
                }
                case ("snapshot", 1):
                {
                    string at = At();
                    Expect(")");
                    return Snapshot(RowAt(store, at, projection: false));
                }
                case ("erase_swap", 1):
                {
                    EnsureWritable(store);
                    string at = At();
                    Expect(")");
                    return new Value(Void, Access.Value, $"{store.Code}.EraseSwap({at})");
                }
                default:
                    throw Error("INVERTED", $"unsupported InvertedArray operation {member} with {arity} arguments");
            }
        }

        // `ps[i] = new Point(...)`: the value after the `=`.
        private Value ReplaceRow(Value row, string? closing = null)
        {
            if (row.Row is not { Store: { } store, Index: { } at }) throw Error("INVERTED", "a row is replaced through its InvertedArray");
            if (!row.Writable || row.Binding is null) throw Error("BORROW", "operation requires a writable referent");
            if (HasConflictingLoan(row, mutable: true)) throw Error("BORROW", "mutation conflicts with an existing loan");
            int from = index;
            NominalType element = ElementOf(row.Type);
            Value value = CheckArgument(Expression(expected: element), element, ParameterMode.ImplicitTake);
            RefuseSuspension(from);
            if (closing is not null) Expect(closing);
            return new Value(Void, Access.Value, $"{store}.Put({at}, {value.Code})");
        }

        // The row is found first, then the value is computed, and then the column is
        // read again, because the value may have made the columns longer.
        private string SetRowField(Value place, Value value, int from)
        {
            RefuseSuspension(from);
            return $"{place.Row!.Code}.Set_{place.Row.Field}({value.Code})";
        }

        private void RefuseSuspension(int from)
        {
            for (int at = from; at < index; at++)
                if (tokens[at].Text == "await")
                    throw Error("INVERTED", "a row is not borrowed across a suspension; give the awaited value a name first");
        }

        // `row.x++` and `row.x += n` name the row twice in C#.
        private void RequirePureRow(int from)
        {
            for (int at = from; at < index; at++)
                if (tokens[at].Text == "(") throw Error("INVERTED", "the place of an update cannot contain a call; give the index a name first");
        }

        // What a call receives for a formal that borrows an object, when the argument is a row.
        private Parameter RowFormal(Parameter formal, List<int>? rows, int slot)
        {
            if (rows is null) throw RowEscapes("this call cannot take a stored row");
            if (formal.Rebind || formal.Mode is not (ParameterMode.Borrow or ParameterMode.MutBorrow))
                throw RowEscapes($"the call may keep or replace {formal.Name}, so it cannot take a stored row");
            rows.Add(slot);
            return formal with { Type = RowType(formal.Type) };
        }

        // Compiles `target` once more, with rows in the given places.
        private void UseRowVariant(Method target, List<int> rows)
        {
            Method original = target.Original ?? target;
            if (target.Suspend || parksForOutput.Contains(original))
                throw RowEscapes($"{PlainName(target.Name)} may suspend, so it cannot borrow a stored row");
            if (target.SignatureOnly || target.ActorKey is not null)
                throw RowEscapes($"{PlainName(target.Name)} cannot take a stored row");
            var key = ($"{target.Owner}.{CallableCode(target)}", target.BodyStart, string.Join(",", rows.Order()));
            if (rowVariants.ContainsKey(key)) return;
            Method variant = target with
            {
                Parameters = [.. target.Parameters.Select((formal, slot) => rows.Contains(slot) ? formal with { Type = RowType(formal.Type) } : formal)],
                Original = original,
            };
            rowVariants.Add(key, variant);
            pendingMembers.Enqueue(variant);
        }

        private void RequireRowReceiver(Method target)
        {
            if (target.Suspend || parksForOutput.Contains(target.Original!))
                throw Error("INVERTED", $"{target.Name} may suspend, so it cannot run on a stored row; call it on snapshot()");
        }

        private void EmitRow(Class row)
        {
            string name = row.RowOf!, type = TypeIdentifier(row.Name), columns = StoreIdentifier(name), item = TypeIdentifier(name);
            Field[] fields = [.. row.Fields];
            bool kept = stateStores.Contains(name);
            string Column(Field field) => ColumnIdentifier(field.Name);
            string Each(string separator, Func<Field, string> text) => string.Join(separator, fields.Select(text));
            Line(0, $"internal sealed partial class {item}");
            Line(0, "{");
            // The last argument keeps this apart from every constructor in the source.
            Line(1, $"internal {item}({columns} store, int at, byte _)");
            Line(1, "{");
            foreach (Field field in fields) Line(2, $"this.{FieldIdentifier(field.Name)} = store.{Column(field)}[at];");
            Line(1, "}");
            Line(1, $"internal void AddTo({columns} store) => store.Add({Each(", ", field => "this." + FieldIdentifier(field.Name))});");
            Line(1, $"internal void PutInto({columns} store, int at)");
            Line(1, "{");
            foreach (Field field in fields) Line(2, $"store.{Column(field)}[at] = this.{FieldIdentifier(field.Name)};");
            Line(1, "}");
            Line(0, "}");
            Line(0, $"internal readonly partial struct {type}({columns} store, int at)");
            Line(0, "{");
            Line(1, $"private readonly {columns} store = store;");
            Line(1, "private readonly int at = at;");
            foreach (Field field in fields)
            {
                Line(1, $"internal {TypeCode(field.Type)} {FieldIdentifier(field.Name)} => store.{Column(field)}[at];");
                if (field.Rebind)
                    Line(1, $"internal void Set_{field.Name}({TypeCode(field.Type)} value)" + (kept ? $" {{ store.Writing(); store.{Column(field)}[at] = value; }}" : $" => store.{Column(field)}[at] = value;"));
            }
            Line(1, $"internal {item} Snapshot() => new(store, at, 0);");
            Line(0, "}");
            Line(0, $"internal sealed class {columns}" + (kept ? " : SourceStateArray" : ""));
            Line(0, "{");
            Line(1, "private int count;");
            foreach (Field field in fields) Line(1, $"internal {TypeCode(field.Type)}[] {Column(field)} = [];");
            Line(1, $"internal {columns}() {{ }}");
            Line(1, $"internal {columns}(long capacity)");
            Line(1, "{");
            Line(2, "if (capacity < 0) throw new ArgumentOutOfRangeException(nameof(capacity), \"InvertedArray capacity is negative\");");
            Line(1, "}");
            Line(1, "internal long Size => count;");
            Line(1, "private int Checked(long index) => (ulong)index < (ulong)count ? (int)index : throw new IndexOutOfRangeException(\"InvertedArray index out of bounds\");");
            Line(1, $"internal {type} At(long index) => new(this, Checked(index));");
            Line(1, "private void Grow()");
            Line(1, "{");
            Line(2, "int length = count == 0 ? 4 : checked(count * 2);");
            foreach (Field field in fields) Line(2, $"Array.Resize(ref {Column(field)}, length);");
            Line(1, "}");
            Line(1, $"internal void Add({item} row) => row.AddTo(this);");
            Line(1, $"internal void Add({Each(", ", field => $"{TypeCode(field.Type)} {BindingIdentifier(field.Name)}")})");
            Line(1, "{");
            Line(2, "int at = count;");
            if (kept) Line(2, "Growing(at);");
            Line(2, $"if (at == {Column(fields[0])}.Length) Grow();");
            foreach (Field field in fields) Line(2, $"{Column(field)}[at] = {BindingIdentifier(field.Name)};");
            Line(2, "count = at + 1;");
            Line(1, "}");
            Line(1, $"internal void Put(long index, {item} row)" + (kept ? " { Writing(); row.PutInto(this, Checked(index)); }" : " => row.PutInto(this, Checked(index));"));
            Line(1, "internal void EraseSwap(long index)");
            Line(1, "{");
            Line(2, "int at = Checked(index), last = count - 1;");
            if (kept) Line(2, "Writing();");
            foreach (Field field in fields) Line(2, $"{Column(field)}[at] = {Column(field)}[last];");
            foreach (Field field in fields.Where(field => field.Type == Text)) Line(2, $"{Column(field)}[last] = null!;");
            Line(2, "count = last;");
            Line(1, "}");
            Line(1, "internal Rows Entries => new(this);");
            // A loop has borrowed the store, so its length does not change.
            Line(1, $"internal struct Rows({columns} store)");
            Line(1, "{");
            Line(2, "private int at = -1;");
            Line(2, "public readonly Rows GetEnumerator() => this;");
            Line(2, "public bool MoveNext() => ++at < store.count;");
            Line(2, $"public readonly {type} Current => new(store, at);");
            Line(1, "}");
            if (kept) EmitStateStore(columns, fields);
            Line(0, "}");
        }
    }
}

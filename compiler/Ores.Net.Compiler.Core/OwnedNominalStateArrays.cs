namespace Ores.Net.Compiler;

// `Array<T>` and `InvertedArray<T>` fields in the state of a general actor. The
// state owns the object that the source works on. The array classes of such a
// program derive from SourceStateArray, which saves the elements before the first
// change of a turn. Every other program has the plain classes.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private bool stateArrays;
        // Classes that an InvertedArray in some actor state stores.
        private readonly HashSet<string> stateStores = new(StringComparer.Ordinal);

        private bool StateArrayPlace(Binding binding, Value place) => StateArrayType(place.Type) &&
            classes.TryGetValue(binding.Type.Name, out Class? owner) && owner.NativeState;

        private void RequireStateStore(Field state)
        {
            ValidateType(state.Type);
        }

        // A column of the stored state holds numbers or text.
        private static string StoredElement(NominalType type) => type == Text ? "string" : "long";
        private static string ToNumber(NominalType type, string code) => type == Int || type == Text ? code : type == Double ? DoubleBits(code) : type == Bool ? $"{code} ? 1L : 0L" : code + ".Tag";
        private string FromNumber(NominalType type, string code) => type == Int || type == Text ? code : type == Double ? DoubleOfBits(code) : type == Bool ? code + " != 0" : $"new {TypeCode(type)}({code})";

        /// <summary>How the state copies its arrays out and back in, for a restart or for another version of the program.</summary>
        private void EmitStateArrayCopies(Class state)
        {
            (Field Field, int At)[] arrays = [.. state.Fields.Select((field, at) => (field, at)).Where(item => StateArrayType(item.field.Type))];
            if (arrays.Length == 0) return;
            Line(1, "protected override Array[] StoreArray(int field) => field switch");
            Line(1, "{");
            foreach (var (field, at) in arrays)
                Line(2, $"{at} => {FieldIdentifier(field.Name)}.Store" + (field.Type.Inverted ? "(" : $"<{StoredElement(field.Type.Argument!)}>(static value => {ToNumber(field.Type.Argument!, "value")}") + "),");
            Line(2, "_ => base.StoreArray(field)");
            Line(1, "};");
            Line(1, "protected override void LoadArray(int field, Array[] columns)");
            Line(1, "{");
            Line(2, "switch (field)");
            Line(2, "{");
            foreach (var (field, at) in arrays)
                Line(3, $"case {at}: {FieldIdentifier(field.Name)} = {TypeCode(field.Type)}.Load" +
                    (field.Type.Inverted ? "(columns" : $"<{StoredElement(field.Type.Argument!)}>(columns, static value => {FromNumber(field.Type.Argument!, "value")}") + "); break;");
            Line(3, "default: base.LoadArray(field, columns); break;");
            Line(2, "}");
            Line(1, "}");
        }

        private void EmitStateArrayClass() => output.AppendLine("""
            internal sealed partial class GuestArray<T> : SourceStateArray
            {
                private readonly List<T> saved = new();
                protected override int Count => items.Count;
                protected override void Save() { saved.Clear(); saved.AddRange(items); }
                protected override void Restore() { items.Clear(); items.AddRange(saved); }
                internal Array[] Store<TStored>(Func<T, TStored> stored)
                {
                    var column = new TStored[items.Count];
                    for (int at = 0; at < column.Length; at++) column[at] = stored(items[at]);
                    return [column];
                }
                internal static GuestArray<T> Load<TStored>(Array[] columns, Func<TStored, T> value)
                {
                    var result = new GuestArray<T>();
                    var column = (TStored[])columns[0];
                    result.items.EnsureCapacity(column.Length);
                    foreach (TStored stored in column) result.items.Add(value(stored));
                    return result;
                }
            }
            """);

        private void EmitStateStore(string columns, Field[] fields)
        {
            string Column(Field field) => ColumnIdentifier(field.Name);
            string Saved(Field field) => "Saved_" + field.Name;
            Line(1, "private int saved;");
            foreach (Field field in fields) Line(1, $"private {TypeCode(field.Type)}[] {Saved(field)} = [];");
            Line(1, "protected override int Count => count;");
            Line(1, "protected override void Save()");
            Line(1, "{");
            Line(2, $"if ({Saved(fields[0])}.Length < count)");
            Line(2, "{");
            foreach (Field field in fields) Line(3, $"{Saved(field)} = new {TypeCode(field.Type)}[{Column(field)}.Length];");
            Line(2, "}");
            foreach (Field field in fields) Line(2, $"Array.Copy({Column(field)}, {Saved(field)}, count);");
            Line(2, "saved = count;");
            Line(1, "}");
            // The columns never get shorter, so the saved rows still fit.
            Line(1, "protected override void Restore()");
            Line(1, "{");
            foreach (Field field in fields) Line(2, $"Array.Copy({Saved(field)}, {Column(field)}, saved);");
            Line(2, "count = saved;");
            Line(1, "}");
            Line(1, "internal Array[] Store()");
            Line(1, "{");
            for (int i = 0; i < fields.Length; i++) Line(2, $"var stored{i} = new {StoredElement(fields[i].Type)}[count];");
            Line(2, "for (int at = 0; at < count; at++)");
            Line(2, "{");
            for (int i = 0; i < fields.Length; i++) Line(3, $"stored{i}[at] = {ToNumber(fields[i].Type, Column(fields[i]) + "[at]")};");
            Line(2, "}");
            Line(2, $"return [{string.Join(", ", fields.Select((_, i) => "stored" + i))}];");
            Line(1, "}");
            Line(1, $"internal static {columns} Load(Array[] columns)");
            Line(1, "{");
            Line(2, $"var result = new {columns}();");
            for (int i = 0; i < fields.Length; i++) Line(2, $"var stored{i} = ({StoredElement(fields[i].Type)}[])columns[{i}];");
            Line(2, "for (int at = 0; at < stored0.Length; at++)");
            Line(3, $"result.Add({string.Join(", ", fields.Select((field, i) => FromNumber(field.Type, $"stored{i}[at]")))});");
            Line(2, "return result;");
            Line(1, "}");
        }
    }
}

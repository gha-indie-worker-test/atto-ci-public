using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// A type that saved state can hold beside <c>int</c>, <c>bool</c> and <c>String</c>,
/// read from the definition that the compiler writes for an upgrade.
/// </summary>
internal abstract class AttoDurableTypeV1
{
    /// <summary>As a state descriptor has it. A type with a definition of its own has a hash of that behind its name.</summary>
    internal abstract string Name { get; }
    internal abstract string Definition { get; }

    /// <summary>The value from what the program keeps in its state.</summary>
    internal abstract object Value(object kept);
    /// <summary>The opposite of <see cref="Value"/>.</summary>
    internal abstract object Kept(object value);

    /// <summary>Null if values of this type cannot be saved.</summary>
    internal static AttoDurableTypeV1? Of(string definition)
    {
        var at = 0;
        try {
            AttoDurableTypeV1? type = definition.StartsWith("enum ", StringComparison.Ordinal) ? new AttoDurableEnumTypeV1(definition, ref at)
                : definition.StartsWith("Array<", StringComparison.Ordinal) || definition.StartsWith("InvertedArray<", StringComparison.Ordinal)
                    ? new AttoDurableArrayTypeV1(definition, ref at) : null;
            return at == definition.Length ? type : null;
        }
        catch (NotSupportedException) { return null; }
    }

    private protected static string Until(string text, ref int at, char end)
    {
        var stop = text.IndexOf(end, at);
        if (stop < 0) throw new NotSupportedException();
        var found = text[at..stop];
        at = stop + 1;
        return found;
    }

    /// <summary>A scalar or an enum.</summary>
    private protected static (string Type, AttoDurableEnumTypeV1? Enum) Part(string text, ref int at)
    {
        if (string.CompareOrdinal(text, at, "enum ", 0, 5) == 0) {
            var inner = new AttoDurableEnumTypeV1(text, ref at);
            return (inner.Name, inner);
        }
        var start = at;
        while (char.IsAsciiLetterOrDigit(text[at]) || text[at] == '_') at++;
        return text[start..at] is "int" or "double" or "bool" or "String" && text[at] is ',' or ')' or ';' or '>' ? (text[start..at], null) : throw new NotSupportedException();
    }

    private protected static string Hashed(string name, string canonical) =>
        name + "#" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)))[..32];
}

/// <param name="Columns">A <c>string[]</c> for text, otherwise a <c>long[]</c>: a bool is 0 or 1, an enum value the number of its case, and a double its bits.
/// An <c>InvertedArray</c> has a column for each field.</param>
internal sealed record AttoDurableArrayV1(AttoDurableArrayTypeV1 Type, Array[] Columns);

/// <summary><c>Array&lt;T&gt;</c> of <c>int</c>, <c>double</c>, <c>bool</c>, <c>String</c> or an enum without payloads, or an <c>InvertedArray&lt;T&gt;</c> of a class with such fields.</summary>
internal sealed class AttoDurableArrayTypeV1 : AttoDurableTypeV1
{
    internal sealed record ColumnOf(string Name, string Type, AttoDurableEnumTypeV1? Enum);

    internal override string Name { get; }
    internal override string Definition { get; }
    internal ColumnOf[] Columns { get; }
    internal bool Inverted { get; }
    /// <summary>Where the columns are in saved state: by name, like the parts of an enum's payload.</summary>
    internal int[] Saved { get; }

    internal AttoDurableArrayTypeV1(string text, ref int at)
    {
        Inverted = text[at] == 'I';
        Until(text, ref at, '<');
        var columns = new List<ColumnOf>();
        string element;
        if (Inverted) {
            if (string.CompareOrdinal(text, at, "class ", 0, 6) != 0) throw new NotSupportedException();
            at += 6;
            element = Until(text, ref at, '{');
            while (text[at] != '}') {
                var field = Until(text, ref at, ':');
                var (type, inner) = Part(text, ref at);
                columns.Add(new(field, type, inner));
                if (text[at++] != ';') throw new NotSupportedException();
            }
            at++;
        }
        else {
            var (type, inner) = Part(text, ref at);
            columns.Add(new("", type, inner));
            element = type;
        }
        if (text[at++] != '>' || columns.Count == 0 || columns.Any(column => column.Enum is { Plain: false })) throw new NotSupportedException();
        Columns = [.. columns];
        Saved = [.. Enumerable.Range(0, Columns.Length).OrderBy(i => Columns[i].Name, StringComparer.Ordinal)];
        if (Inverted) element = Hashed(element, $"atto-state-class-v1\n{element}\n" + string.Concat(Saved.Select(i => $"{Columns[i].Name}:{Columns[i].Type},")) + "\n");
        Name = (Inverted ? "InvertedArray<" : "Array<") + element + ">";
        Definition = text[..at];
    }

    internal override object Value(object kept) => new AttoDurableArrayV1(this, [.. (Array[])kept]);
    internal override object Kept(object value) => ((AttoDurableArrayV1)value).Columns;

    /// <summary>
    /// Column after column, because a program stores them so. A column has the letter
    /// of its type and the number of its elements; an enum column then names its cases once.
    /// </summary>
    internal void Write(MemoryStream bytes, AttoDurableArrayV1 value, int limit)
    {
        Span<byte> word = stackalloc byte[8];
        bytes.WriteByte(Inverted ? (byte)7 : (byte)6);
        if (Inverted) Short(bytes, word, Columns.Length);
        foreach (var i in Saved) {
            var (name, type, known) = Columns[i];
            var column = value.Columns[i];
            if (Inverted) Text(bytes, word, name);
            var width = Width(type);
            // Before the copy, which could be large.
            if (bytes.Length + (long)column.Length * width > limit) throw AttoDurableBytesV1.TooLarge();
            bytes.WriteByte(type switch { "int" => 1, "bool" => 2, "String" => 3, "double" => 8, _ => 4 });
            BinaryPrimitives.WriteInt32BigEndian(word, column.Length);
            bytes.Write(word[..4]);
            if (known is not null) {
                Short(bytes, word, known.Cases.Length);
                foreach (var one in known.Cases) Text(bytes, word, one.Name);
            }
            if (column is string[] texts) {
                foreach (var text in texts) {
                    AttoDurableBytesV1.WriteText(bytes, name, text);
                    if (bytes.Length > limit) throw AttoDurableBytesV1.TooLarge();
                }
                continue;
            }
            foreach (var number in (long[])column) {
                if (width == 8) BinaryPrimitives.WriteInt64BigEndian(word, number);
                else if (width == 2) BinaryPrimitives.WriteUInt16BigEndian(word, checked((ushort)number));
                else word[0] = number != 0 ? (byte)1 : (byte)0;
                bytes.Write(word[..width]);
            }
        }

        static void Short(MemoryStream bytes, Span<byte> word, int value)
        {
            BinaryPrimitives.WriteUInt16BigEndian(word, checked((ushort)value));
            bytes.Write(word[..2]);
        }

        static void Text(MemoryStream bytes, Span<byte> word, string text)
        {
            var utf8 = Encoding.UTF8.GetBytes(text);
            Short(bytes, word, utf8.Length);
            bytes.Write(utf8);
        }
    }

    /// <summary>The bytes of an element; of text, those of its length.</summary>
    private static int Width(string type) => type switch { "int" or "double" => 8, "bool" => 1, "String" => 4, _ => 2 };

    /// <summary>After the letter of the type. What it does not check here, the caller finds by writing the value again.</summary>
    internal AttoDurableArrayV1 Read(ref ReadOnlySpan<byte> rest)
    {
        var columns = new Array[Columns.Length];
        if (Inverted) rest = rest[2..];
        foreach (var i in Saved) {
            if (Inverted) rest = rest[(2 + BinaryPrimitives.ReadUInt16BigEndian(rest))..];
            var (_, type, known) = Columns[i];
            var count = BinaryPrimitives.ReadInt32BigEndian(rest[1..]);
            rest = rest[5..];
            if (known is not null) {
                rest = rest[2..];
                foreach (var _ in known.Cases) rest = rest[(2 + BinaryPrimitives.ReadUInt16BigEndian(rest))..];
            }
            var width = Width(type);
            if (count < 0 || (long)count * width > rest.Length) throw new ArgumentException("more elements than bytes");
            if (type == "String") {
                var texts = new string[count];
                columns[i] = texts;
                for (var at = 0; at < count; at++) texts[at] = AttoDurableBytesV1.ReadText(ref rest);
                if (count != columns[Saved[0]].Length) throw new ArgumentException("not a value of its type");
                continue;
            }
            var cells = rest[..(count * width)];
            var column = new long[count];
            columns[i] = column;
            for (var at = 0; at < count; at++) column[at] = width == 8 ? BinaryPrimitives.ReadInt64BigEndian(cells[(at * 8)..])
                : width == 1 ? cells[at] : BinaryPrimitives.ReadUInt16BigEndian(cells[(at * 2)..]);
            if (known is not null && column.Any(number => number >= known.Cases.Length) || count != columns[Saved[0]].Length) throw new ArgumentException("not a value of its type");
            rest = rest[cells.Length..];
        }
        return new(this, columns);
    }
}

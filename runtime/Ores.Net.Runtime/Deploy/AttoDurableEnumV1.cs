using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Deploy;

/// <summary>An enum value in saved state: its case by name, so that the number of a case does not matter.</summary>
/// <param name="Parts">The payload: longs, bools, strings and other enum values.</param>
internal sealed record AttoDurableEnumV1(AttoDurableEnumTypeV1 Type, int Case, object[] Parts);

/// <summary>
/// An enum that saved state can hold, read from the definition that the compiler
/// writes for an upgrade: <c>enum Level{Low();High(by:int);}</c>.
/// </summary>
internal sealed class AttoDurableEnumTypeV1
{
    /// <param name="Parts">In the order of the source, which is how the program keeps them.</param>
    /// <param name="Saved">Where the parts are in saved state: by name, as in Java, where a record has no order of its own.</param>
    internal sealed record CaseOf(string Name, (string Type, AttoDurableEnumTypeV1? Enum)[] Parts, int[] Saved);

    /// <summary>The name and a hash of the definition, as Java's state descriptors have them: <c>Level#</c> and 32 digits.</summary>
    internal string Name { get; }
    internal string Definition { get; }
    internal CaseOf[] Cases { get; }
    /// <summary>No case has a payload. The program then keeps only the number of the case.</summary>
    internal bool Plain { get; }

    /// <summary>Null if it is not an enum, or if it holds something that cannot be saved.</summary>
    internal static AttoDurableEnumTypeV1? Of(string definition)
    {
        if (!definition.StartsWith("enum ", StringComparison.Ordinal)) return null;
        var at = 0;
        try { return new AttoDurableEnumTypeV1(definition, ref at) is var type && at == definition.Length ? type : null; }
        catch (NotSupportedException) { return null; }
    }

    private AttoDurableEnumTypeV1(string text, ref int at)
    {
        var start = at;
        at += "enum ".Length;
        var name = Until(text, ref at, '{');
        var cases = new List<CaseOf>();
        var canonical = new StringBuilder("atto-state-enum-v1\n").Append(name).Append('\n');
        while (text[at] != '}') {
            var written = Until(text, ref at, '(');
            var parts = new List<(string, AttoDurableEnumTypeV1?)>();
            var names = new List<string>();
            while (text[at] != ')') {
                var part = Until(text, ref at, ':');
                names.Add(part);
                AttoDurableEnumTypeV1? inner = null;
                string type;
                if (string.CompareOrdinal(text, at, "enum ", 0, 5) == 0) type = (inner = new(text, ref at)).Name;
                else {
                    var from = at;
                    while (char.IsAsciiLetter(text[at])) at++;
                    type = text[from..at];
                    if (type is not ("int" or "bool" or "String") || text[at] is not (',' or ')')) throw new NotSupportedException();
                }
                parts.Add((type, inner));
                if (text[at] == ',') at++;
            }
            at++;
            Until(text, ref at, ';');
            int[] saved = [.. Enumerable.Range(0, parts.Count).OrderBy(i => names[i], StringComparer.Ordinal)];
            canonical.Append(written).Append('=').Append(cases.Count + 1).Append(names.Any(one => one.Length != 0) ? '{' : '(');
            // A payload without a name is called value in Java.
            foreach (var i in saved) canonical.Append(names[i].Length == 0 ? "value" : names[i]).Append(':').Append(parts[i].Item1).Append(',');
            canonical.Append('\n');
            cases.Add(new(written, [.. parts], saved));
        }
        at++;
        Cases = [.. cases];
        Plain = Cases.All(one => one.Parts.Length == 0);
        Definition = text[start..at];
        Name = name + "#" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical.ToString())))[..32];
    }

    private static string Until(string text, ref int at, char end)
    {
        var stop = text.IndexOf(end, at);
        if (stop < 0) throw new NotSupportedException();
        var found = text[at..stop];
        at = stop + 1;
        return found;
    }

    /// <summary>The value from what the program keeps: the number of the case, or that and the payload as characters.</summary>
    internal AttoDurableEnumV1 Value(object kept)
    {
        if (kept is long plain) return new(this, checked((int)plain), []);
        ReadOnlySpan<char> cells = (string)kept;
        return Read(ref cells);
    }

    private AttoDurableEnumV1 Read(ref ReadOnlySpan<char> cells)
    {
        var at = checked((int)Number(ref cells));
        var parts = Cases[at].Parts;
        var values = new object[parts.Length];
        for (var i = 0; i < parts.Length; i++) {
            if (parts[i].Enum is { } inner) values[i] = inner.Read(ref cells);
            else if (parts[i].Type == "String") {
                var length = checked((int)Number(ref cells));
                values[i] = cells[..length].ToString();
                cells = cells[length..];
            }
            else values[i] = parts[i].Type == "bool" ? Number(ref cells) != 0 : Number(ref cells);
        }
        return new(this, at, values);

        static long Number(ref ReadOnlySpan<char> cells)
        {
            var value = System.Runtime.InteropServices.MemoryMarshal.Cast<char, long>(cells[..4])[0];
            cells = cells[4..];
            return value;
        }
    }

    /// <summary>The opposite of <see cref="Value"/>.</summary>
    internal object Kept(AttoDurableEnumV1 value)
    {
        if (Plain) return (long)value.Case;
        var cells = new StringBuilder();
        Write(cells, value);
        return cells.ToString();
    }

    private static void Write(StringBuilder cells, AttoDurableEnumV1 value)
    {
        Number(cells, value.Case);
        foreach (var part in value.Parts)
            switch (part) {
                case AttoDurableEnumV1 inner: Write(cells, inner); break;
                case string text: Number(cells, text.Length); cells.Append(text); break;
                case bool flag: Number(cells, flag ? 1 : 0); break;
                default: Number(cells, (long)part); break;
            }

        static void Number(StringBuilder cells, long value) =>
            cells.Append(System.Runtime.InteropServices.MemoryMarshal.Cast<long, char>(new Span<long>(ref value)));
    }
}

using System;

namespace Ores.Net.Compiler;

// Vocabulary normalization only; not a checked effect allowance or runtime authority.
public static class CallableEffectSpellingV1
{
    public enum Form { Prefix, Trailing, Annotation }
    public readonly record struct Spelling(Form Kind, string Token);
    public readonly record struct Row(ushort VocabularyBits);
    private static readonly string[] Lower = { "throws", "raises", "panics", "suspends",
        "blocking", "allocates", "locks", "spawns", "sends", "receives", "nondeterministic", "unsafe" };
    private static readonly string[] Upper = { "Throws", "Raises", "Panics", "Suspends",
        "Blocking", "Allocates", "Locks", "Spawns", "Sends", "Receives", "Nondeterministic", "Unsafe" };
    private static FormatException Invalid() => new("E_EFFECT_HEADER: unknown or misplaced effect");

    private static ushort Decode(Spelling entry)
    {
        if (entry.Kind == Form.Prefix)
            return entry.Token is "susp" or "suspends" or "⧖" or "∂" ? (ushort)8 : throw Invalid();
        if (entry.Kind == Form.Trailing && entry.Token == "susp") return 8;
        var names = entry.Kind switch { Form.Trailing => Lower, Form.Annotation => Upper, _ => throw Invalid() };
        for (int i = 0; i < names.Length; ++i)
            if (string.Equals(names[i], entry.Token, StringComparison.Ordinal)) return (ushort)(1 << i);
        throw Invalid();
    }

    public static Row Normalize(ReadOnlySpan<Spelling> entries)
    {
        if (entries.Length > Lower.Length) throw new FormatException("E_EFFECT_HEADER: too many entries");
        ushort bits = 0;
        foreach (var entry in entries)
        {
            ushort bit = Decode(entry);
            if ((bits & bit) != 0) throw new FormatException("E_EFFECT_HEADER: duplicate effect");
            bits = (ushort)(bits | bit);
        }
        return new Row(bits);
    }
}

using System;
using System.Collections.Generic;
using static Ores.Net.Compiler.CallableEffectSpellingV1;

string[] lower = { "throws", "raises", "panics", "suspends", "blocking", "allocates",
    "locks", "spawns", "sends", "receives", "nondeterministic", "unsafe" };
string[] upper = { "Throws", "Raises", "Panics", "Suspends", "Blocking", "Allocates",
    "Locks", "Spawns", "Sends", "Receives", "Nondeterministic", "Unsafe" };
static void Check(bool ok) { if (!ok) throw new Exception("effect spelling mismatch"); }
static void Reject(Spelling[] entries)
{
    try { Normalize(entries); }
    catch (FormatException e) { Check(e.Message.StartsWith("E_EFFECT_HEADER:", StringComparison.Ordinal)); return; }
    throw new Exception("invalid spelling accepted");
}
int checks = 0, duplicates = 0;
for (int mask = 0; mask < 4096; ++mask)
{
    var a = new List<Spelling>(); var b = new List<Spelling>(); var mixed = new List<Spelling>();
    for (int i = 0; i < 12; ++i)
    {
        if ((mask & (1 << i)) == 0) continue;
        var t = new Spelling(Form.Trailing, lower[i]); var n = new Spelling(Form.Annotation, upper[i]);
        a.Add(t); b.Add(n);
        mixed.Add(i == 3 ? new Spelling(Form.Prefix, "susp") : i % 2 == 0 ? t : n);
    }
    foreach (var row in new[] { a, b, mixed }) { Check(Normalize(row.ToArray()).VocabularyBits == mask); ++checks; }
    foreach (var entry in b)
    {
        var invalid = new List<Spelling>(a) { entry };
        Reject(invalid.ToArray()); ++duplicates;
    }
}
foreach (string token in new[] { "susp", "suspends", "⧖", "∂" })
{
    var e = new Spelling(Form.Prefix, token);
    Check(Normalize(new[] { e }).VocabularyBits == 8);
    Reject(new[] { e, new Spelling(Form.Trailing, "susp") });
}
Check(Normalize(new[] { new Spelling(Form.Trailing, "susp") }).VocabularyBits == 8);
foreach (var e in new[] { new Spelling(Form.Annotation, "suspends"), new Spelling(Form.Trailing, "Suspends"),
    new Spelling(Form.Prefix, "locks"), new Spelling(Form.Annotation, "Unknown"),
    new Spelling(Form.Trailing, "suspends "), new Spelling(Form.Trailing, ""),
    new Spelling(Form.Annotation, "Throws(Error)"), new Spelling((Form)99, "Locks") })
    Reject(new[] { e });
Check(checks == 12288 && duplicates == 24576);
Console.WriteLine($"HOST_ONLY rows={checks} duplicate_controls={duplicates}");

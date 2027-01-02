using System.Text.RegularExpressions;

namespace Atto.Cil.Compiler;

/// <summary>
/// Names the language feature behind a refusal the parser could only describe
/// by position. It runs on sources the compiler already refused, so it can
/// never turn a valid program away for using one of these words as a name.
/// </summary>
internal static class UnsupportedFeature
{
    private static readonly Regex Ignored = new(
        """//[^\r\n]*|/\*.*?\*/|"(?:\\.|[^"\\\r\n])*"?""",
        RegexOptions.Singleline | RegexOptions.CultureInvariant);

    private static readonly (Regex Mark, string Code, string Message)[] Features =
    [
        (Words(@"\br?pipe\b"), "E_UNSUPPORTED_CONTINUOUS_PIPE",
            "typed pipe/rpipe needs checked source/sink DATA transport and NativeAOT PipeHandle"),
        (Words("=>"), "E_UNSUPPORTED_MAP_ENTRY",
            "first-class Entry<K,V> and Map<K,V> require checked CIL ownership/lowering"),
        (Words(@"\b(?:Result|Option|Ok|Err|Some|None|Error|trap|throw|raise|panic|try|catch|finally|defer|recover)\b|\?|\bint\s*\.\s*parse\b"),
            "E_UNSUPPORTED_RESULT_EFFECTS",
            "Result/Option, postfix ?, trap and source Error handling require typed CIL lowering"),
        (Words(@"\b(?:Map|Entry)\b"), "E_UNSUPPORTED_MAP_ENTRY",
            "typed Map/Entry runtime and CIL lowering are not implemented"),
        (Words(@"\bRecord\b"), "E_UNSUPPORTED_RECORD",
            "closed Record static slot access and mutable field lowering are not implemented"),
        (Words(@"[\[\]]"), "E_UNSUPPORTED_INDEX_WRITE",
            "bracket indexing needs checked Map/Record type resolution; nominal Struct brackets are prohibited"),
    ];

    private static Regex Words(string pattern) => new(pattern, RegexOptions.CultureInvariant);

    internal static CompilerError Explain(CompilerError refusal, string source)
    {
        // Every other code already says exactly what is wrong.
        if (refusal.Code is not ("E_LEX" or "E_PARSE" or "E_NAME" or "E_RETURN_TYPE"))
            return refusal;
        string code = Ignored.Replace(source, " ");
        foreach (var (mark, name, message) in Features)
            if (mark.IsMatch(code)) return new CompilerError(name, $"{message} ({refusal.Code}: {refusal.Message})");
        return refusal;
    }
}

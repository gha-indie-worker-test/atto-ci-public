namespace Ores.Net.Compiler;

/// <summary>
/// Look ahead only through lexical trivia when checking the contextual
/// `task { ... }` safety gate. The word `task` remains legal as a normal
/// identifier without a following Task body.
///
/// This does not enable Task syntax; it prevents comments from hiding an
/// unsupported independently scheduled execution boundary.
/// </summary>
internal static class ContextualTaskBoundary
{
    // Generated subset of atto-common-source DiagnosticCodes.cs
    private const string E_BANG_KEYWORD_WHITESPACE = "E_BANG_KEYWORD_WHITESPACE";
    private const string E_REMOVED_RT_FAIL = "E_REMOVED_RT_FAIL";

    // Keep the exact legacy exception type and message for all existing callers.
    internal sealed record Rejection(string Code, int Start, int End, string Detail);

    private static FormatException Failure(string code, int start, int end, string detail)
    {
        var error = new FormatException($"{code}: {detail} at offset {start}");
        error.Data[typeof(Rejection)] = new Rejection(code, start, end, detail);
        return error;
    }

    internal static void RejectLifetimeCall(string source, string word, int index, int offset)
    {
        if (word is not ("lt" or "lifetime") || index >= source.Length || source[index] != '!') return;
        int next = SkipTrivia(source, index + 1);
        if (next < source.Length && source[next] == '(')
            throw Failure("E_LIFETIME_CONTEXT", offset, index + 1,
                "declare lt! a in the signature and use lt=a on borrowed types");
    }

    internal static void CheckBangSeparator(string source, string word, int index, int offset)
    {
        RejectLifetimeCall(source, word, index, offset);
        if (index >= source.Length || source[index] != '!' ||
            word is not ("trap" or "throw" or "raise" or "panic" or "copy" or "take" or
                "move" or "borrow" or "share" or "pin" or "drop" or "pipe" or "rpipe" or
                "stop" or "expand"))
            return;
        var suffix = source.AsSpan(index);
        if (suffix.StartsWith("!=", StringComparison.Ordinal) ||
            (suffix.StartsWith("!eq", StringComparison.Ordinal) &&
                PortableUnicodeIdentifier.PartWidth(source, index + 3) == 0))
            return;
        bool extended = (word == "copy" && suffix.StartsWith("!!", StringComparison.Ordinal)) ||
                        (word == "trap" && suffix.StartsWith("!?", StringComparison.Ordinal));
        int after = index + (extended ? 2 : 1);
        if (after >= source.Length || source[after] is not (' ' or '\t' or '\r' or '\n' or '\v' or '\f'))
            throw Failure(E_BANG_KEYWORD_WHITESPACE, offset, after, "whitespace required after bang keyword");
    }

    internal static bool OpensBlock(string source, int index)
    {
        int next = SkipTrivia(source, index);
        return next < source.Length && source[next] == '{';
    }

    internal static void RejectRemovedRtFail(string source, int index, int offset)
    {
        int next = SkipTrivia(source, index);
        if (source.AsSpan(next).StartsWith("fail", StringComparison.Ordinal) &&
            PortableUnicodeIdentifier.PartWidth(source, next + 4) == 0)
            throw Failure(E_REMOVED_RT_FAIL, offset, next + 4, "use typed throw! or raise!");
    }

    private static int SkipTrivia(string source, int index)
    {
        while (index < source.Length)
        {
            if (char.IsWhiteSpace(source[index]))
            {
                index++;
                continue;
            }
            if (source[index] == '/' && index + 1 < source.Length
                && source[index + 1] == '/')
            {
                index += 2;
                while (index < source.Length &&
                       source[index] is not ('\n' or '\r' or '\u0085' or '\u2028' or '\u2029'))
                    index++;
                continue;
            }
            if (source[index] == '/' && index + 1 < source.Length
                && source[index + 1] == '*')
            {
                index += 2;
                int depth = 1;
                while (depth > 0)
                {
                    if (index >= source.Length)
                        throw new FormatException("unterminated block comment after task");
                    if (index + 1 < source.Length && source[index] == '/'
                        && source[index + 1] == '*')
                    {
                        if (++depth > 128)
                            throw new FormatException("block comment nesting exceeds 128");
                        index += 2;
                    }
                    else if (index + 1 < source.Length && source[index] == '*'
                             && source[index + 1] == '/')
                    {
                        depth--;
                        index += 2;
                    }
                    else index++;
                }
                continue;
            }
            return index;
        }
        return index;
    }
}


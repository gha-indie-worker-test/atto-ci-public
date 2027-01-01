using Ores.Net.Compiler;

static void Expect(string code, Action check)
{
    try { check(); }
    catch (FormatException e) when (e.Message.StartsWith(code + ":", StringComparison.Ordinal)) { return; }
    throw new Exception("Missing " + code);
}

foreach (var word in new[] { "lt", "lifetime" })
{
    foreach (var gap in new[] { "", " ", "\n" })
        Expect("E_LIFETIME_CONTEXT",
            () => ContextualTaskBoundary.CheckBangSeparator(word + "!" + gap + "(x, result);", word, word.Length, 0));
    ContextualTaskBoundary.CheckBangSeparator(word + "! a", word, word.Length, 0);
}
foreach (var token in new[] { "throw!", "raise!", "panic!", "copy!!", "trap!?" })
{
    int index = token.IndexOf('!');
    string word = token[..index];
    foreach (var tail in new[] { "", "x", "/*comment*/", "\u00a0x" })
        Expect("E_BANG_KEYWORD_WHITESPACE",
            () => ContextualTaskBoundary.CheckBangSeparator(token + tail, word, index, 0));
    foreach (var tail in new[] { " x", "\tx", "\nx", "\rx", "\vx", "\fx" })
        ContextualTaskBoundary.CheckBangSeparator(token + tail, word, index, 0);
}
foreach (var src in new[] { "trap!=x", "trap!eq x", "trap!eq" })
    ContextualTaskBoundary.CheckBangSeparator(src, "trap", 4, 0);
foreach (var gap in new[] { " ", " /* gap */ ", "\n" })
    Expect("E_REMOVED_RT_FAIL", () => ContextualTaskBoundary.RejectRemovedRtFail("rt" + gap + "fail;", 2, 0));
ContextualTaskBoundary.RejectRemovedRtFail("rt failure;", 2, 0);
Console.WriteLine("65 diagnostic boundary cases passed");

namespace Ores.Net.Compiler;

/// <summary>
/// Refuses singleton declarations with the code the Rust and Cranelift
/// compilers use. Called for each token as it is read, so a singleton body the
/// lexer does not know cannot hide the reason.
/// </summary>
internal static class SingletonAdmission
{
    private const string Unsupported =
        "ORES-SINGLETON-UNSUPPORTED: singleton declarations require exactly-once complete publication, " +
        "cycle/failure semantics, runtime-derived actor authority for shared state, and five-backend guest execution parity";

    /// <param name="previous">The word <paramref name="back"/> tokens before this one; empty before the first.</param>
    internal static void Check(string text, int offset, Func<int, string> previous)
    {
        // define singleton, define pub singleton, pub define singleton
        bool declared = text == "singleton" &&
            (previous(1) == "define" || previous(1) == "pub" && previous(2) == "define");
        // singleton Name as. A callable or variable named singleton is an ordinary name.
        bool bare = text == "as" && previous(2) == "singleton";
        if (declared || bare)
            throw new FormatException($"{Unsupported} at offset {offset}");
    }
}

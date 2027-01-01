namespace Ores.Net.Compiler;

// `/` on two ints gives a double (atto-spec decisions/2026-12-31-int-division.md).
// A front end without a floating-point type refuses it and never truncates.
internal static class IntDivision
{
    internal const string Message =
        "E_INT_DIVISION: '/' on two ints gives a double, which this compiler does not support here; " +
        "use Integer.div_trunc(a, b) for whole-number division";

    internal static FormatException Refuse(int offset) => new(Message + " at offset " + offset);
}

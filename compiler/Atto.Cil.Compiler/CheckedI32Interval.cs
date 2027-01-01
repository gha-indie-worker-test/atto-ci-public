namespace Atto.Cil.Compiler;

// Widened mathematical bounds for the closed signed-i32 compiler profile.
// Callers supply validated signed-i32 bounds and comparison thresholds.
internal static class CheckedI32Interval
{
    internal readonly record struct Bounds(long Lo, long Hi);

    internal static bool Possible(string op, Bounds a, Bounds b) => op switch
    {
        "<" => a.Lo < b.Hi,
        "<=" => a.Lo <= b.Hi,
        ">" => a.Hi > b.Lo,
        ">=" => a.Hi >= b.Lo,
        "eq" => a.Lo <= b.Hi && b.Lo <= a.Hi,
        "neq" => !(a.Lo == a.Hi && b.Lo == b.Hi && a.Lo == b.Lo),
        _ => throw new ArgumentException("Invalid signed-i32 comparison", nameof(op))
    };

    internal static Bounds? Restrict(Bounds r, string op, long k)
    {
        long lo = r.Lo, hi = r.Hi;
        switch (op)
        {
            case "<": hi = Math.Min(hi, k - 1); break;
            case "<=": hi = Math.Min(hi, k); break;
            case ">": lo = Math.Max(lo, k + 1); break;
            case ">=": lo = Math.Max(lo, k); break;
            case "eq": lo = Math.Max(lo, k); hi = Math.Min(hi, k); break;
            case "neq": if (lo == k) lo++; else if (hi == k) hi--; break;
            default: throw new ArgumentException("Invalid signed-i32 comparison", nameof(op));
        }
        return lo > hi ? null : new Bounds(lo, hi);
    }

    internal static Bounds Hull(Bounds a, Bounds b) =>
        new(Math.Min(a.Lo, b.Lo), Math.Max(a.Hi, b.Hi));

    internal static Bounds? Join(Bounds? a, Bounds? b) =>
        a is null ? b : b is null ? a : Hull(a.Value, b.Value);
}

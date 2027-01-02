using System.Globalization;

namespace Ores.Net.Runtime;

/// <summary>What compiled code needs for <c>double</c> besides the operators of .NET.</summary>
public static class AttoDouble
{
    /// <summary>The fewest digits that read back as the same number, always with a
    /// decimal point. There is no exponent from 1.0e-4 up to, but not including,
    /// 1.0e16. Every backend prints the same text.</summary>
    public static string Text(double number)
    {
        if (double.IsNaN(number)) return "NaN";
        if (double.IsInfinity(number)) return number > 0 ? "Infinity" : "-Infinity";
        // .NET finds the digits; where the point and the exponent go is decided here.
        string shortest = Shortest(number);
        bool negative = shortest[0] == '-';
        int exponentAt = shortest.IndexOf('E');
        ReadOnlySpan<char> mantissa = shortest.AsSpan(negative ? 1 : 0, (exponentAt < 0 ? shortest.Length : exponentAt) - (negative ? 1 : 0));
        int exponent = exponentAt < 0 ? 0 : int.Parse(shortest.AsSpan(exponentAt + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);
        int point = mantissa.IndexOf('.');
        string digits = point < 0 ? mantissa.ToString() : string.Concat(mantissa[..point], mantissa[(point + 1)..]);
        // The value is 0.digits times ten to this power.
        int scale = (point < 0 ? mantissa.Length : point) + exponent;
        int zeros = digits.Length - digits.AsSpan().TrimStart('0').Length;
        digits = digits.Trim('0');
        if (digits.Length == 0) return negative ? "-0.0" : "0.0";
        scale -= zeros;
        string text = scale is < -3 or > 16
            ? $"{digits[0]}.{(digits.Length == 1 ? "0" : digits[1..])}e{(scale - 1).ToString(CultureInfo.InvariantCulture)}"
            : scale <= 0 ? "0." + new string('0', -scale) + digits
            : digits.Length <= scale ? digits.PadRight(scale, '0') + ".0"
            : digits[..scale] + "." + digits[scale..];
        return negative ? "-" + text : text;
    }

    private static string Shortest(double number)
    {
        long bits = BitConverter.DoubleToInt64Bits(number);
        const long Fraction = (1L << 52) - 1;
        if ((bits & Fraction) != 0 || (bits & ~Fraction & long.MaxValue) == 0) return number.ToString("R", CultureInfo.InvariantCulture);
        // Below a power of two the gap is half as wide as above it, and "R" then gives
        // digits that read back as another number, as for 2^-958. So look for them here.
        for (int digits = 15; ; digits++)
        {
            string nearest = number.ToString("E" + (digits - 1).ToString(CultureInfo.InvariantCulture), CultureInfo.InvariantCulture);
            if (digits == 17 || ReadsAs(nearest, number)) return nearest;
            // The nearest candidate can miss while the next one away from zero reads back.
            char[] next = nearest.ToCharArray();
            int last = nearest.IndexOf('E') - 1;
            while (next[last] is '9' or '.') { if (next[last] == '9') next[last] = '0'; if (--last < 0) break; }
            if (last < 0 || next[last] == '-') continue;
            next[last]++;
            if (ReadsAs(next, number)) return new string(next);
        }
    }

    private static bool ReadsAs(ReadOnlySpan<char> text, double number) =>
        double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture) == number;

    /// <summary>Equality of two values of one type. NaN differs from itself and 0.0 equals
    /// -0.0, which <see cref="EqualityComparer{T}"/> has the other way round.</summary>
    public static bool Same<T>(T left, T right) => typeof(T) == typeof(double)
        ? (double)(object)left! == (double)(object)right!
        : EqualityComparer<T>.Default.Equals(left, right);
}

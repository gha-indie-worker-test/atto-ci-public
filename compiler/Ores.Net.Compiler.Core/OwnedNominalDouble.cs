using System.Globalization;

namespace Ores.Net.Compiler;

// `double`, an IEEE 754 binary64 number. It is a C# double wherever an int is a
// long. An int next to a double converts to the nearest double. In a comparison
// that could change the answer for a large int, so there only a literal that
// converts exactly is admitted.
public static partial class OresStructuredParser
{
    // `1.5` and `1.5e-3`: digits on both sides of the point, which is at `point` if
    // there is one. Returns where the number ends.
    private static int EndOfFraction(string source, int point)
    {
        bool DigitAt(int at) => at < source.Length && char.IsAsciiDigit(source[at]);
        int Digits(int at)
        {
            while (DigitAt(at) || at < source.Length && source[at] == '_' && DigitAt(at + 1)) at++;
            return at < source.Length && source[at] == '_' ? throw new FormatException($"Invalid digit separator at offset {at}") : at;
        }
        if (point >= source.Length || source[point] != '.' || !DigitAt(point + 1)) return point;
        int end = Digits(point + 1);
        if (end >= source.Length || source[end] is not ('e' or 'E')) return end;
        int power = end + 1 < source.Length && source[end + 1] is '+' or '-' ? end + 2 : end + 1;
        return DigitAt(power) ? Digits(power) : end;
    }

    private sealed partial class NominalSourceReader
    {
        private static readonly NominalType Double = new("double");
        private bool UsesDouble => sourceScopes.Any(scope => scope.Tokens.Any(token =>
            token.Text is "double" or "f64" or "/" || token.Text.Length > 2 && char.IsAsciiDigit(token.Text[0]) && token.Text.Contains('.')));

        // `double` is no reserved word, so it can still name a function or a variable.
        private bool AtDoubleType => Current.Text is "double" or "f64" &&
            tokens[Math.Min(index + 1, tokens.Count - 1)].Text is not ("=" or ":" or "<-" or "as" or ";" or "(");

        private bool ReadDouble(out string? result)
        {
            result = null;
            string token = Current.Text;
            if (token.Length == 0 || !char.IsAsciiDigit(token[0]) || !token.Contains('.')) return false;
            double value = double.Parse(token.Replace("_", "", StringComparison.Ordinal), NumberStyles.Float, CultureInfo.InvariantCulture);
            if (double.IsInfinity(value)) throw Error("LITERAL", "E_LITERAL: the number is too large for a double");
            index++;
            result = value.ToString("R", CultureInfo.InvariantCulture) + "D";
            return true;
        }

        /// <summary>Whether an operator works on double: one is on at least one side, or `/` stands between two ints.</summary>
        private static bool WorksOnDouble(string op, NominalType left, NominalType right) =>
            left == Int && right == Int ? op == "/" : (left == Double || left == Int) && (right == Double || right == Int);

        private Value DoubleBinary(string op, Value left, Value right)
        {
            bool compares = op is "eq" or "neq" or "==" or "!=" or "!eq" or "<" or "<=" or ">" or ">=";
            if (!compares && op is not ("+" or "-" or "*" or "/")) throw Error("TYPE", $"E_TYPE: {op} is not defined for double");
            string Operand(Value side)
            {
                if (side.Type == Double) return side.Code;
                if (compares && !ExactLiteral(side.Code))
                    throw Error("TYPE", "E_TYPE: an int and a double are compared only when the int is a literal; convert the int first, as in `1.0 * n`");
                return $"(double)({side.Code})";
            }
            string sign = op switch { "eq" => "==", "neq" or "!eq" => "!=", _ => op };
            return new Value(compares ? Bool : Double, Access.Value, $"({Operand(left)} {sign} {Operand(right)})");
        }

        // An int literal that a double holds exactly, maybe in brackets.
        private static bool ExactLiteral(string code) => code.Trim('(', ')') is { Length: > 1 } literal && literal[^1] == 'L' &&
            long.TryParse(literal[..^1], NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long value) &&
            value is >= -(1L << 53) and <= 1L << 53;

        /// <summary>A scalar as a String, for to_string and for output.</summary>
        private static string TextCode(Value scalar) => scalar.Type == Text ? scalar.Code
            : scalar.Type == Double ? $"Ores.Net.Runtime.AttoDouble.Text({scalar.Code})" : $"GuestText.Format({scalar.Code})";

        // Where values are kept as whole numbers, a double is kept as its 64 bits.
        private static string DoubleBits(string code) => $"BitConverter.DoubleToInt64Bits({code})";
        private static string DoubleOfBits(string code) => $"BitConverter.Int64BitsToDouble({code})";

        // The fields of an enum are compared as source compares them: NaN differs from itself.
        private void EmitDoubleEquality(string type, IEnumerable<(string Code, NominalType Type)> fields)
        {
            Line(1, $"public bool Equals({type} other) => Tag == other.Tag && {string.Join(" && ", fields.Select(field =>
                field.Type == Double || field.Type.Enum ? $"{field.Code} == other.{field.Code}" : $"Equals({field.Code}, other.{field.Code})"))};");
            Line(1, "public override int GetHashCode() => Tag.GetHashCode();");
        }
    }
}

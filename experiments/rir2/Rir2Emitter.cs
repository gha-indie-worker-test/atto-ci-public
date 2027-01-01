using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

// Build-time only. No guest source or caller-provided names enter the output.
public static class Rir2Emitter
{
    const int MaxBytes = 11 + 256 * 6;
    static int DecimalPair(ReadOnlySpan<byte> pair)
    {
        int x = pair[0] - '0', y = pair[1] - '0';
        if (x < 0 || x > 9 || y < 0 || y > 9) throw new InvalidDataException();
        return x * 10 + y;
    }

    public static string Emit(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 17 || bytes.Length > MaxBytes || (bytes.Length-11)%6 != 0 ||
            !bytes.StartsWith("RIR2 "u8) || bytes[7]!=' ' || bytes[10]!='\n')
            throw new InvalidDataException();
        int width = DecimalPair(bytes[5..]), count = DecimalPair(bytes[8..]);
        if (width is not (8 or 16 or 32 or 64) || count is <2 or >16)
            throw new InvalidDataException();
        var rows = new List<(char op, int dst, int src)>();
        for (int i=11; i<bytes.Length; i+=6)
        {
            char op = (char)bytes[i];
            int dst = DecimalPair(bytes[(i+1)..]), src = DecimalPair(bytes[(i+3)..]);
            if (op is not ('a' or 's' or 'x' or 'w') || src==dst ||
                src>=count || dst>=count || bytes[i+5]!='\n') throw new InvalidDataException();
            rows.Add((op,dst,src));
        }
        var output = new StringBuilder("public static class Rir2\n{\n");
        void Line(FormattableString line) => output.Append(FormattableString.Invariant(line)).Append('\n');
        foreach (bool inverse in new[]{false,true})
        {
            string name = inverse ? "Inverse" : "Forward";
            Line($"    public static void {name}(System.Span<ulong> r)");
            output.Append("    {\n");
            Line($"        if (r.Length != {count}) throw new System.ArgumentException();");
            if (width < 64)
                Line($"        foreach (ulong v in r) if ((v >> {width}) != 0) throw new System.ArgumentException();");
            for (int i=0; i<rows.Count; ++i)
            {
                var (op,d,s) = rows[inverse ? rows.Count-1-i : i];
                if (op=='w')
                {
                    Line($"        {{ ulong t = r[{d}]; r[{d}] = r[{s}]; r[{s}] = t; }}");
                    continue;
                }
                char sign = op switch { 'x'=>'^', 'a'=>inverse?'-':'+', _=>inverse?'+':'-' };
                ulong mask = ulong.MaxValue >> (64-width);
                Line($"        r[{d}] = unchecked(r[{d}] {sign} r[{s}]) & {mask}UL;");
            }
            output.Append("    }\n");
        }
        return output.Append("}\n").ToString();
    }

    public static int Main()
    {
        try
        {
            byte[] buffer = new byte[MaxBytes+1];
            int n = Console.OpenStandardInput().ReadAtLeast(buffer,buffer.Length,false);
            byte[] source = Encoding.ASCII.GetBytes(Emit(buffer.AsSpan(0,n)));
            using var stream = Console.OpenStandardOutput();
            stream.Write(source);
            return 0;
        }
        catch (InvalidDataException) { return 1; }
        catch (IOException) { return 2; }
    }
}

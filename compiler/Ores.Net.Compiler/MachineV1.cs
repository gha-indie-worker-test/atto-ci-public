using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Ores.Net.Compiler;

// The checker is selected by the trusted host, never by a guest program.
internal static class MachineV1
{
    internal static int Run(string[] args)
    {
        if (args.Length != 2 || !Path.IsPathFullyQualified(args[1]))
        {
            Console.Error.WriteLine("expected --machine-v1 /absolute/path/to/checker");
            return 2;
        }
        try
        {
            using var child = Process.Start(new ProcessStartInfo(args[1])
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                ArgumentList = { "projection" }
            }) ?? throw new IOException("machine checker unavailable");
            if (!child.WaitForExit(15000))
            {
                child.Kill();
                throw new IOException("machine checker timed out");
            }
            string data = ReadReply(child.StandardOutput.BaseStream);
            string error = ReadReply(child.StandardError.BaseStream);
            if (child.ExitCode == 1 && data.Length == 0 &&
                Regex.IsMatch(error, @"\AE_SM_[A-Z0-9_]+ at byte [0-9]+\n\z", RegexOptions.CultureInvariant))
            {
                Console.Error.Write(error);
                return 1;
            }
            if (child.ExitCode != 0 || error.Length != 0) throw new IOException("machine checker failed");
            Console.Write(Lower(data));
            return 0;
        }
        catch (Exception e) when (e is IOException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            Console.Error.WriteLine(e.Message);
            return 1;
        }
    }

    private static string ReadReply(Stream stream)
    {
        Span<byte> buffer = stackalloc byte[513];
        int n = stream.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
        if (n > 512) throw new IOException("machine reply too long");
        return Encoding.ASCII.GetString(buffer[..n]);
    }

    internal static string Lower(string line)
    {
        static IOException Invalid() => new("invalid machine projection");
        if (line.Length > 512 || !line.EndsWith('\n')) throw Invalid();
        var words = line[..^1].Split(' ');
        if (words.Length is < 3 or > 129 || words[0] != "atto.scalar.projection.v1" ||
            words[1].Length != 1 || words[1][0] is < '1' or > '4') throw Invalid();
        int count = words[1][0] - '0';
        string parameters = string.Join(", ", Enumerable.Range(0, count)
            .Select(i => "long p" + i.ToString(CultureInfo.InvariantCulture)));
        var stack = new Stack<string>();
        for (int i = 2; i < words.Length; i++)
        {
            string op = words[i];
            if (op.Length != 2 || op[1] < '0' || op[1] - '0' >= count) throw Invalid();
            string arg = "p" + op[1];
            if (op[0] == 'p') stack.Push(arg);
            else if (op[0] == 'z' && stack.Count >= 2)
            {
                string other = stack.Pop();
                string zero = stack.Pop();
                stack.Push($"({arg} == 0L ? {zero} : {other})");
            }
            else throw Invalid();
        }
        if (stack.Count != 1) throw Invalid();
        return $"public static class Machine {{ public static long entry({parameters}) {{ return {stack.Pop()}; }} }}\n";
    }
}

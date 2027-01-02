using System.Diagnostics;
using System.Text;

internal static class Emitter
{
    private static bool Identifier(string text) =>
        text.Length is > 0 and <= 63 && !char.IsAsciiDigit(text[0]) &&
        text.All(c => c == '_' || char.IsAsciiLetterLower(c) || char.IsAsciiDigit(c));

    private static async Task<int> Main(string[] args)
    {
        bool buffer = args is ["--native-dep-v1", "regular", _, _, _, _, "bytes->bytes"];
        bool session = args is ["--native-session-v1", "regular", "archive_store", "session_blocking", _, _];
        if (!OperatingSystem.IsLinux() || !(buffer || session)) return 1;
        string package = args[2], symbol = args[3], digest = args[4], file = args[5];
        string? checker = Environment.GetEnvironmentVariable(buffer ? "ATTO_BUFFER_CHECKER" : "ATTO_SESSION_CHECKER");
        if (!Path.IsPathFullyQualified(checker ?? "") || !Identifier(package) || !Identifier(symbol) ||
            digest.Length != 64 || !digest.All(char.IsAsciiHexDigitLower) ||
            !Path.IsPathFullyQualified(file) || !file.EndsWith(".atto", StringComparison.Ordinal))
            return 1;
        string expected = $"bytes->bytes {package} {symbol} {digest}";

        var info = new ProcessStartInfo(checker!) { UseShellExecute = false, RedirectStandardOutput = true };
        info.Environment.Clear();
        foreach (var arg in args) info.ArgumentList.Add(arg);
        try
        {
            using var process = Process.Start(info)!;
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            try
            {
                // One extra byte distinguishes a full response from an overlong one.
                var bytes = new byte[(buffer ? expected.Length : 65 * 3) + 2];
                int count = await process.StandardOutput.BaseStream.ReadAtLeastAsync(
                    bytes, bytes.Length, throwOnEndOfStream: false, cancellationToken: deadline.Token);
                if (count == bytes.Length || count < 7 || bytes[count - 1] != '\n') return 1;
                await process.WaitForExitAsync(deadline.Token);
                string plan = Encoding.ASCII.GetString(bytes, 0, count - 1);
                if (process.ExitCode != 0 || (buffer ? plan != expected : !Valid(plan))) return 1;
                Console.WriteLine(Guest(package, symbol, digest, buffer ? null : plan));
                return 0;
            }
            finally
            {
                if (!process.HasExited) process.Kill();
            }
        }
        catch (Exception error) when (error is OperationCanceledException or IOException or System.ComponentModel.Win32Exception)
        {
            Console.Error.WriteLine("Native call checker failed.");
            return 1;
        }
    }

    // Keep the generated literals closed even if the host checker is incompatible.
    private static bool Valid(string plan)
    {
        if (plan.Length % 3 != 0) return false;
        bool live = false;
        for (int i = 0; i < plan.Length; i += 3)
        {
            if (!char.IsAsciiDigit(plan[i + 1]) || !char.IsAsciiDigit(plan[i + 2])) return false;
            int index = (plan[i + 1] - '0') * 10 + (plan[i + 2] - '0');
            switch (plan[i])
            {
                case 'a' when index == 0: break;
                case 'p' when index == 0 && !live: live = true; break;
                case 'c' when index == 0 && live: live = false; break;
                case 's' when live:
                case 'v':
                case 'r':
                    if (index * 3 >= i || !"avs".Contains(plan[index * 3])) return false;
                    if (plan[i] == 'r') return i + 3 == plan.Length;
                    break;
                default: return false;
            }
        }
        return false;
    }

    private static string Guest(string package, string symbol, string digest, string? plan)
    {
        string entry = plan == null ? "atto_native_launch_buffer" : "atto_native_launch_session";
        string extraParam = plan == null ? "" : ", byte* plan";
        string extraArg = plan == null ? "" : ", plan";
        string fixedPlan = plan == null ? "" : $"fixed (byte* plan = \"{plan}\"u8)";
        int argc = plan == null ? 11 : 10;
        return $$"""
        using System;
        using System.Runtime.InteropServices;

        internal static unsafe class Guest
        {
            [DllImport("atto_session", EntryPoint = "{{entry}}",
                ExactSpelling = true, CallingConvention = CallingConvention.Cdecl)]
            private static extern int Launch(int argc, nint* argv, byte* package,
                byte* symbol, byte* digest{{extraParam}});

            public static int Main(string[] args)
            {
                if (args.Length != {{argc - 1}} || args[0] != "regular") return 1;
                nint* argv = stackalloc nint[{{argc + 1}}];
                new Span<nint>(argv, {{argc + 1}}).Clear();
                try
                {
                    argv[0] = Marshal.StringToCoTaskMemUTF8("atto");
                    for (int i = 0; i < args.Length; ++i)
                    {
                        if (args[i].Contains('\uFFFD')) return 1;
                        argv[i + 1] = Marshal.StringToCoTaskMemUTF8(args[i]);
                    }
                    fixed (byte* package = "{{package}}"u8)
                    fixed (byte* symbol = "{{symbol}}"u8)
                    fixed (byte* digest = "{{digest}}"u8)
                    {{fixedPlan}}
                        return Launch({{argc}}, argv, package, symbol, digest{{extraArg}});
                }
                finally
                {
                    for (int i = 0; i < {{argc}}; ++i) Marshal.FreeCoTaskMem(argv[i]);
                }
            }
        }
        """;
    }
}

using System.Diagnostics;
using System.Text;

internal static class Emitter
{
    private static async Task<int> Main(string[] args)
    {
        string? checker = Environment.GetEnvironmentVariable("ATTO_SESSION_CHECKER");
        if (!OperatingSystem.IsLinux() || !Path.IsPathFullyQualified(checker ?? "") ||
            args is not ["--native-session-v1", "regular", "archive_store", "session_blocking", var digest, var file] ||
            digest.Length != 64 || !digest.All(char.IsAsciiHexDigitLower) ||
            !Path.IsPathFullyQualified(file) || !file.EndsWith(".atto", StringComparison.Ordinal))
            return 1;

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
                var bytes = new byte[65 * 3 + 2];
                int count = await process.StandardOutput.BaseStream.ReadAtLeastAsync(
                    bytes, bytes.Length, throwOnEndOfStream: false, cancellationToken: deadline.Token);
                if (count == bytes.Length || count < 7 || bytes[count - 1] != '\n') return 1;
                await process.WaitForExitAsync(deadline.Token);
                string plan = Encoding.ASCII.GetString(bytes, 0, count - 1);
                if (process.ExitCode != 0 || !Valid(plan)) return 1;
                Console.WriteLine(Guest(digest, plan));
                return 0;
            }
            finally
            {
                if (!process.HasExited) process.Kill();
            }
        }
        catch (Exception error) when (error is OperationCanceledException or IOException or System.ComponentModel.Win32Exception)
        {
            Console.Error.WriteLine("Native session checker failed.");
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

    private static string Guest(string digest, string plan) => $$"""
        using System;
        using System.Runtime.InteropServices;

        internal static unsafe class Guest
        {
            [DllImport("atto_session", EntryPoint = "atto_native_launch_session",
                ExactSpelling = true, CallingConvention = CallingConvention.Cdecl)]
            private static extern int Launch(int argc, nint* argv, byte* package,
                byte* symbol, byte* digest, byte* plan);

            public static int Main(string[] args)
            {
                if (args.Length != 9 || args[0] != "regular") return 1;
                nint* argv = stackalloc nint[11];
                new Span<nint>(argv, 11).Clear();
                try
                {
                    argv[0] = Marshal.StringToCoTaskMemUTF8("atto");
                    for (int i = 0; i < args.Length; ++i)
                    {
                        if (args[i].Contains('\uFFFD')) return 1;
                        argv[i + 1] = Marshal.StringToCoTaskMemUTF8(args[i]);
                    }
                    fixed (byte* package = "archive_store"u8)
                    fixed (byte* symbol = "session_blocking"u8)
                    fixed (byte* digest = "{{digest}}"u8)
                    fixed (byte* plan = "{{plan}}"u8)
                        return Launch(10, argv, package, symbol, digest, plan);
                }
                finally
                {
                    for (int i = 0; i < 10; ++i) Marshal.FreeCoTaskMem(argv[i]);
                }
            }
        }
        """;
}

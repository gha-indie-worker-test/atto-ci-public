// Fixed full-width return channel; guest stdout remains untouched.
using System.Globalization;
internal static class Program {
    private static int Main(string[] args) {
        if (args.Length != 1) return 64;
        long value = AttoGenerated.Functions.main();
        using var stream = new System.IO.FileStream(args[0], System.IO.FileMode.CreateNew);
        using var writer = new System.IO.StreamWriter(stream, new System.Text.UTF8Encoding(false));
        writer.Write(value.ToString(CultureInfo.InvariantCulture));
        writer.Write("\n");
        return 0;
    }
}

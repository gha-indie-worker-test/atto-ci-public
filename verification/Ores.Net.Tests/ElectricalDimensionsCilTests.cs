using System.Globalization;
using System.Reflection;
using System.Runtime.Loader;
using Ores.Net.Compiler;

// Actual compiler -> emitted CIL -> CLR execution, not NativeAOT evidence.
static class ElectricalDimensionsCilTests
{
    public static void Run(string fixture)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        int values = 0, diagnostics = 0, traps = 0;
        string work = Path.Combine(Path.GetTempPath(), "atto-electrical-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(work);
        try
        {
            foreach (string line in File.ReadLines(fixture).Where(line => !line.StartsWith('#')))
            {
                var row = line.Split('\t');
                if (row.Length != 4 || !ids.Add(row[0])) throw new Exception("invalid fixture row");
                var (id, kind, want, source) = (row[0], row[1], row[2], row[3]);
                string dir = Path.Combine(work, id);
                Directory.CreateDirectory(dir);
                string output = Path.Combine(dir, "OresGenerated.dll");
                if (kind == "diagnostic")
                {
                    try
                    {
                        var rejected = OresParser.TryLowerVerifiedRefinementModule(source) ?? throw new Exception("not admitted profile");
                        CilEmitter.EmitLibrary(rejected, output);
                    }
                    catch (FormatException error) when (error.Message.Contains(want + ":", StringComparison.Ordinal))
                    {
                        if (File.Exists(output)) throw new Exception(id + ": published rejected output");
                        diagnostics++;
                        continue;
                    }
                    throw new Exception(id + ": expected " + want);
                }

                var module = OresParser.TryLowerVerifiedRefinementModule(source) ?? throw new Exception(id + ": not admitted profile");
                CilEmitter.EmitLibrary(module, output);
                var context = new AssemblyLoadContext(id, isCollectible: true);
                try
                {
                    using var stream = File.OpenRead(output);
                    var run = context.LoadFromStream(stream).GetType("Oreslang.Generated.OresProgram", true)!
                        .GetMethod("Run", BindingFlags.Public | BindingFlags.Static) ?? throw new Exception("no Run method");
                    if (kind == "value")
                    {
                        if (run.Invoke(null, null) is not long got || got != long.Parse(want, CultureInfo.InvariantCulture))
                            throw new Exception(id + ": wrong result");
                        values++;
                    }
                    else if (kind == "arithmeticFailure")
                    {
                        try { _ = run.Invoke(null, null); }
                        catch (TargetInvocationException error) when (
                            (want == "divisionByZero" && error.InnerException is DivideByZeroException) ||
                            (want == "integerOverflow" && error.InnerException is OverflowException))
                        {
                            traps++;
                            continue;
                        }
                        throw new Exception(id + ": expected " + want);
                    }
                    else throw new Exception(id + ": unknown outcome");
                }
                finally { context.Unload(); }
                Console.WriteLine("ELECTRICAL_CIL_PASS " + id);
            }
            if (ids.Count != 27 || values != 17 || diagnostics != 8 || traps != 2)
                throw new Exception("incomplete electrical corpus");
            string strict = File.ReadLines(fixture).First(line => !line.StartsWith('#')).Split('\t')[3];
            try { _ = OresParser.LowerVerifiedStrict(strict); }
            catch (FormatException error) when (error.Message.Contains("E_VERIFY_UNSUPPORTED:", StringComparison.Ordinal))
            {
                Console.WriteLine("ELECTRICAL_CIL_VERIFIED 27 cases; strict rejection; not NativeAOT");
                return;
            }
            throw new Exception("strict profile admitted compound dimensions");
        }
        finally { Directory.Delete(work, recursive: true); }
    }
}

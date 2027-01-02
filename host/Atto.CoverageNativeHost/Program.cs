using System.Globalization;
using Ores.Net.Runtime;

// Runs one guest from `oresnet compile-coverage-v1` exactly like Ores.Net.NativeHost, then writes
// its counters. The guest is linked at publish; there is no JIT and no dynamic loading.
string? receipt = Environment.GetEnvironmentVariable("ATTO_COVERAGE_RECEIPT");
if (args.Length != 0 || string.IsNullOrEmpty(receipt) || Path.Exists(receipt) ||
    !int.TryParse(Environment.GetEnvironmentVariable("ATTO_COVERAGE_SITES"), NumberStyles.None,
        CultureInfo.InvariantCulture, out int sites) || sites is < 1 or > CoverageCountersV1.MaxSites)
{
    await Console.Error.WriteLineAsync(
        "atto-coverage: set ATTO_COVERAGE_RECEIPT to a new file and ATTO_COVERAGE_SITES to the map's site count");
    return 125;
}
long result = 0;
int exit = await RuntimeHost.ExecuteAsync(() => result = Oreslang.Generated.OresProgram.Run());
await using var file = new FileStream(receipt, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, useAsync: true);
await file.WriteAsync(CoverageCountersV1.Receipt(sites, exit, result));
return exit;

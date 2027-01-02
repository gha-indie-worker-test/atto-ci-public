using System.Globalization;
// Direct static link to compiler-emitted CIL: no reflection, dynamic load,
// source fallback, or process-exit truncation of the guest i64.
Console.WriteLine(Oreslang.Generated.OresProgram.Run().ToString(CultureInfo.InvariantCulture));
return 0;

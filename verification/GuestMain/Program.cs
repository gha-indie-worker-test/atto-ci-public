// Runs the main of one compiled guest and exits with the value it returns.
// Accepts the output of oresnet compile-structured and of atto-cil.
using System.Reflection;

var guest = Assembly.LoadFrom(Path.GetFullPath(args[0]));
var main = guest.GetType("Oreslang.Generated.OresProgram")?.GetMethod("Run", BindingFlags.Public | BindingFlags.Static)
    ?? guest.GetType("AttoGenerated.Functions", throwOnError: true)!.GetMethod("main", BindingFlags.Public | BindingFlags.Static)!;
return (int)main.CreateDelegate<Func<long>>()();

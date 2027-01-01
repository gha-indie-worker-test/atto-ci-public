// Runs the main of one OresGenerated.dll and exits with the value it returns.
using System.Reflection;

var run = Assembly.LoadFrom(Path.GetFullPath(args[0]))
    .GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
    .GetMethod("Run", BindingFlags.Public | BindingFlags.Static)!
    .CreateDelegate<Func<long>>();
return (int)run();

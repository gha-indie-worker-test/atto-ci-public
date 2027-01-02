// Loads one compiled guest and prints what main returned. All arithmetic and
// selection results come from the generated CIL.
using System.Globalization;
using System.Reflection;

var guest = Assembly.LoadFrom(Path.GetFullPath(args[0]));
var main = guest.GetType("AttoGenerated.Functions", true)!.GetMethod("main", BindingFlags.Public | BindingFlags.Static)!;
try
{
    Console.WriteLine(((long)main.Invoke(null, null)!).ToString(CultureInfo.InvariantCulture));
    return 0;
}
catch (TargetInvocationException e) when (e.InnerException is OverflowException)
{
    Console.Error.WriteLine("arithmetic overflow");
    return 1;
}

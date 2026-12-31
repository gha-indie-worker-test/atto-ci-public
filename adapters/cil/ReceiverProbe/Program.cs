using System.Reflection;

var module = Assembly.LoadFile(Path.GetFullPath(args[0]));
var type = module.GetType("AttoGenerated.Functions", true)!;
var entries = type.GetMethods(BindingFlags.Public | BindingFlags.Static | BindingFlags.DeclaredOnly);
if (entries.Length != 1 || entries[0].Name != "main") throw new Exception("unexpected public API");
if (!type.GetMethods(BindingFlags.NonPublic | BindingFlags.Static).Any(m => m.Name.StartsWith("$self_")))
    throw new Exception("missing receiver slots");
var value = (long)entries[0].Invoke(null, null)!;
if (value != long.Parse(args[1])) throw new Exception($"guest returned {value}");
Console.WriteLine($"PASS {args[0]} = {value}");

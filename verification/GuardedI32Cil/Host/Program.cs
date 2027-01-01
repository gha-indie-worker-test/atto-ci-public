using System.Globalization;
using System.Reflection;
using System.Runtime.Loader;
if(args.Length<2)return 2;
var asm=AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.GetFullPath(args[0]));
var method=asm.GetType("AttoGenerated.Functions",true)!.GetMethod("main",BindingFlags.Static|BindingFlags.Public)!;
if(method.ReturnType!=typeof(int)||method.GetParameters().Length!=1||method.GetParameters()[0].ParameterType!=typeof(int))return 3;
var main=method.CreateDelegate<Func<int,int>>();
foreach(string arg in args[1..])
{
    int x=int.Parse(arg,CultureInfo.InvariantCulture);
    try{Console.WriteLine(main(x).ToString(CultureInfo.InvariantCulture));}
    catch(OverflowException){Console.WriteLine("OVERFLOW");}
}
return 0;

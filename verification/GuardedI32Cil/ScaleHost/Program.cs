using System.Globalization;
using System.Reflection;
using System.Reflection.Emit;
using System.Runtime.Loader;
using System.Buffers.Binary;

// Inspect actual method IL, not bytes searched inside operands.
if (args.Length < 3) return 2;
int expected = int.Parse(args[1], CultureInfo.InvariantCulture);
if (expected is < 0 or > 30) return 2;
var asm = AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.GetFullPath(args[0]));
var method = asm.GetType("AttoGenerated.Functions", true)!.GetMethod("main",
    BindingFlags.Public | BindingFlags.Static)!;
if (method.ReturnType != typeof(int) || method.GetParameters().Length != 1 ||
    method.GetParameters()[0].ParameterType != typeof(int)) return 3;
byte[] bytes = method.GetMethodBody()!.GetILAsByteArray()!;
var opcodes = typeof(OpCodes).GetFields(BindingFlags.Public | BindingFlags.Static)
    .Where(f => f.FieldType == typeof(OpCode)).Select(f => (OpCode)f.GetValue(null)!)
    .GroupBy(o => unchecked((ushort)o.Value)).ToDictionary(g => g.Key, g => g.First());
var instructions = new List<(OpCode Op, int? Value)>();
for (int pc = 0; pc < bytes.Length;)
{
    ushort code = bytes[pc++];
    if (code == 0xfe) code = (ushort)(0xfe00 | bytes[pc++]);
    if (!opcodes.TryGetValue(code, out var op)) return 4;
    int length = op.OperandType switch
    {
        OperandType.InlineNone => 0,
        OperandType.ShortInlineI or OperandType.ShortInlineVar or OperandType.ShortInlineBrTarget => 1,
        OperandType.InlineVar => 2,
        OperandType.InlineI or OperandType.InlineBrTarget => 4,
        _ => throw new InvalidDataException("unexpected operand type in scalar guest")
    };
    if (length > bytes.Length - pc) return 4;
    int? value = null;
    if (op == OpCodes.Ldc_I4_S) value = unchecked((sbyte)bytes[pc]);
    else if (op == OpCodes.Ldc_I4) value = BinaryPrimitives.ReadInt32LittleEndian(bytes.AsSpan(pc,4));
    else if (op.Value >= OpCodes.Ldc_I4_0.Value && op.Value <= OpCodes.Ldc_I4_8.Value)
        value = op.Value - OpCodes.Ldc_I4_0.Value;
    instructions.Add((op,value));
    pc += length;
}
int shifts = 0, multiplies = 0;
for (int i = 0; i < instructions.Count; ++i)
{
    var op = instructions[i].Op;
    if (op == OpCodes.Mul_Ovf) multiplies++;
    if (op != OpCodes.Shl) continue;
    shifts++;
    if (i < 2 || i + 1 >= instructions.Count ||
        instructions[i-2].Op != OpCodes.Conv_I8 ||
        instructions[i-1].Value != expected ||
        instructions[i+1].Op != OpCodes.Conv_Ovf_I4) return 5;
}
if (expected == 0 ? shifts != 0 || multiplies != 1 : shifts != 1 || multiplies != 0) return 5;
var main = method.CreateDelegate<Func<int,int>>();
foreach (string arg in args[2..])
{
    int x = int.Parse(arg,CultureInfo.InvariantCulture);
    try { Console.WriteLine(main(x).ToString(CultureInfo.InvariantCulture)); }
    catch (OverflowException) { Console.WriteLine("OVERFLOW"); }
}
return 0;

using Ores.Net.Compiler;

// Source -> existing lexer/precedence reader -> verified u64 SSA -> CIL.
if (args.Length != 2) throw new ArgumentException("usage: Emitter CASE OUTPUT");
var expression = args[0] switch
{
    "max" => "18446744073709551615-1+1",
    "multiply" => "4294967295*4294967297",
    "add-overflow" => "18446744073709551615+1-1",
    "sub-underflow" => "0-1",
    "mul-overflow" => "9223372036854775808*2*0",
    "divide" => "Integer.div_trunc(18446744073709551615, 2)",
    "divide-zero" => "Integer.div_trunc(18446744073709551615, 0)",
    "high-divisor" => "Integer.div_trunc(18446744073709551615, 9223372036854775808)",
    "divide-nested" => "Integer.div_trunc(20, Integer.div_trunc(3, 2))",
    "overflow-first" => "(18446744073709551615+1)+Integer.div_trunc(1, 0)",
    "zero-first" => "Integer.div_trunc(1, 0)+(18446744073709551615+1)",
    "precedence" => "1+8*3-2",
    "left-assoc" => "20-8-3",
    "parentheses" => "20-(8-3)",
    _ => throw new ArgumentException("unknown case")
};
var checkedIr = OresParser.LowerUnsigned("pub fnc main():u64{return " + expression + ";}");
var output = Path.GetFullPath(args[1]);
Directory.CreateDirectory(Path.GetDirectoryName(output)!);
CilEmitter.EmitUnsignedLibrary(checkedIr, output);

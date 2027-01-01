using System;
using System.IO;
using System.Text;
using System.Globalization;

static class GenerateTests
{
    static void Main()
    {
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        foreach (string bad in new[]{"", "RIR2 08 02\n","RIR2 08 02\na0000\n",
            "RIR2 08 02\na0002\n","RIR2 08 02\nz0001\n","RIR2 08 02\na0001\r\n",
            "RIR2 08 02\na0001\n\0","RIR2 08 17\nx0001\n","RIR2 07 02\na0001\n",
            "RIR2 08 02\n"+new string('x',257*6)})
        {
            try { Rir2Emitter.Emit(Encoding.ASCII.GetBytes(bad)); }
            catch(InvalidDataException) { continue; }
            throw new Exception("invalid program accepted");
        }
        var calls=new StringBuilder();
        foreach(int w in new[]{8,16,32,64})
        for(int n=2;n<=16;n++)
        {
            string id=$"Profile{w}_{n}";
            var rows=new StringBuilder($"RIR2 {w:D2} {n:D2}\n");
            int length=n==16?256:n+4;
            for(int i=0;i<length;i++)
            {
                int d=i%n,s=(i+1)%n;
                rows.Append($"{"asxw"[i%4]}{d:D2}{s:D2}\n");
            }
            string code=Rir2Emitter.Emit(Encoding.ASCII.GetBytes(rows.ToString()));
            Console.WriteLine($"namespace {id} {{\n{code}}}");
            calls.AppendLine($"Test.Check({w},{n},{id}.Rir2.Forward,{id}.Rir2.Inverse);");
        }
        Console.WriteLine("static class Run { static void Main() {"+calls+"} }");
    }
}

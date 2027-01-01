using System;
using System.Collections.Generic;
using System.Linq;
using Ores.Net.Runtime;
using static Ores.Net.Runtime.StdinByteFramer.Status;

internal static class Program
{
    private static int cases;
    private static void Require(bool ok) { if (!ok) throw new Exception("framing invariant"); }
    private static List<string> Oracle(byte[] input, int limit)
    {
        List<string> output = new(); int start = 0;
        for (int i = 0; i <= input.Length; i++)
        {
            bool lf = i < input.Length && input[i] == 10;
            if (!lf && i != input.Length) continue;
            if (!lf && i == start) break;
            int end = i - (lf && i > start && input[i-1] == 13 ? 1 : 0);
            if (end-start > limit) { output.Add("quota"); return output; }
            output.Add(Convert.ToHexString(input.AsSpan(start,end-start))); start=i+1;
        }
        output.Add("eof"); return output;
    }
    private static void Accept(StdinByteFramer f,List<string> output)
    {
        byte[] record = f.Record() ?? throw new Exception("no ready record");
        string value = Convert.ToHexString(record); output.Add(value);
        Array.Fill(record,(byte)99); Require(Convert.ToHexString(f.Record()!)==value);
        Require(f.Feed(new byte[]{1})==new StdinByteFramer.Step(Busy,0));
        Require(f.Finish()==Busy && f.Acknowledge() && !f.Acknowledge() && f.Record() is null);
    }
    private static StdinByteFramer.Status Chunk(StdinByteFramer f,List<string> output,ReadOnlySpan<byte> input)
    {
        while (!input.IsEmpty)
        {
            var step=f.Feed(input);
            Require(step.Consumed>0 && step.Consumed<=input.Length);input=input[step.Consumed..];
            if(step.Status==Quota)return Quota;
            if(step.Status==Record)Accept(f,output);
            else Require(step.Status==NeedInput && input.IsEmpty);
        }
        return NeedInput;
    }
    private static List<string> Run(byte[] input,int limit,int mask)
    {
        var f=new StdinByteFramer(limit); List<string> output=new();int start=0;
        Require(f.Feed(ReadOnlySpan<byte>.Empty).Status==NeedInput);
        for(int end=1;end<=input.Length;end++)
        {
            if(end!=input.Length && (mask & (1<<(end-1)))==0)continue;
            if(Chunk(f,output,input.AsSpan(start,end-start))==Quota)
            {
                Require(f.Finish()==Quota && f.Feed(input).Consumed==0);
                output.Add("quota");return output;
            }
            start=end;
        }
        var terminal=f.Finish();if(terminal==Record){Accept(f,output);terminal=f.Finish();}
        Require((terminal==Eof||terminal==Quota)&&f.Finish()==terminal);
        Require(f.Feed(input)==new StdinByteFramer.Step(terminal,0));
        output.Add(terminal==Eof?"eof":"quota");return output;
    }
    private static void Walk(byte[] input,int remaining)
    {
        for(int limit=1;limit<=3;limit++)
        {
            var expected=Oracle(input,limit);
            for(int mask=0;mask<(1<<Math.Max(0,input.Length-1));mask++)
            {
                Require(Run(input,limit,mask).SequenceEqual(expected));cases++;
            }
        }
        if(remaining>0)foreach(byte b in new byte[]{0,10,13,65,194,162,255})
        {
            byte[] next=new byte[input.Length+1];input.CopyTo(next,0);next[^1]=b;Walk(next,remaining-1);
        }
    }
    public static void Main(string[] args)
    {
        if(args.Length!=0)
        {
            using var pipe=Console.OpenStandardInput();var f=new StdinByteFramer(8);
            List<string> output=new();byte[] bytes=new byte[2];int n;
            while((n=pipe.Read(bytes,0,bytes.Length))!=0)
                Require(Chunk(f,output,bytes.AsSpan(0,n))==NeedInput);
            var end=f.Finish();if(end==Record){Accept(f,output);end=f.Finish();}
            Require(end==Eof && output.SequenceEqual(new[]{"F09F9880","","780D"}));
            Console.WriteLine("PASS actual OS pipe byte framing");return;
        }
        Walk(Array.Empty<byte>(),4);Require(cases==62058);
        byte[] large=new byte[65538];Array.Fill(large,(byte)65);large[65536]=13;large[65537]=10;
        var framer=new StdinByteFramer(65536);
        Require(framer.Feed(large).Status==Record && framer.Record()?.Length==65536);
        Require(framer.Acknowledge() && framer.Finish()==Eof);
        Console.WriteLine($"PASS {cases} .NET byte framing cases");
    }
}

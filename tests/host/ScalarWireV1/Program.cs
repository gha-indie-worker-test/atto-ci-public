// HOST_ONLY scalar interchange candidate. Not native FFI or compiler integration.
using System;
using System.Buffers.Binary;
using System.IO;
internal static class Program
{
    private const ulong Exp=0x7ff0000000000000UL,Frac=0x000fffffffffffffUL,Canon=0x7ff8000000000000UL;
    private static void Check(bool ok){if(!ok)throw new InvalidOperationException("scalar wire invariant");}
    private static byte[] Encode(ulong x)
    {
        if((x&Exp)==Exp&&(x&Frac)!=0)x=Canon;
        byte[] b=new byte[8];BinaryPrimitives.WriteUInt64LittleEndian(b,x);return b;
    }
    private static ulong? Decode(ReadOnlySpan<byte> b)
    {
        if(b.Length!=8)return null;
        ulong x=BinaryPrimitives.ReadUInt64LittleEndian(b);
        return b.SequenceEqual(Encode(x))?x:null;
    }
    private static bool? Boolean(byte x)=>x<=1?x==1:null;
    private static void Main(string[] args)
    {
        Check(args.Length==2);
        for(int i=0;i<256;i++){bool? v=Boolean((byte)i);Check(v.HasValue==(i<2));if(v.HasValue)Check(v.Value==(i==1));}
        int count=0,changed=0;
        using(var records=File.Create(args[0]))
        using(var outcomes=File.Create(args[1]))
        {
            ulong[] fractions={0,1,2,(1UL<<51)-1,1UL<<51,(1UL<<51)+1,Frac};
            for(ulong sign=0;sign<2;sign++)for(ulong e=0;e<2048;e++)foreach(ulong f in fractions)
            {
                ulong x=(sign<<63)|(e<<52)|f,want=e==2047&&f!=0?Canon:x;
                byte[] b=Encode(x);Check(Decode(b)==want&&b.AsSpan().SequenceEqual(Encode(want)));
                byte[] raw=new byte[8];BinaryPrimitives.WriteUInt64LittleEndian(raw,x);
                ulong? v=Decode(raw);Check(v.HasValue==(x==want));if(v.HasValue)Check(v.Value==x);else changed++;
                records.Write(b);outcomes.WriteByte(v.HasValue?(byte)1:(byte)0);count++;
            }
        }
        Check(count==28672&&changed==11);
        Check(Encode(1UL<<63).AsSpan().SequenceEqual(new byte[]{0,0,0,0,0,0,0,128}));
        Check(Encode(Canon).AsSpan().SequenceEqual(new byte[]{0,0,0,0,0,0,248,127}));
        for(int n=0;n<16;n++)if(n!=8)Check(Decode(new byte[n]) is null);
        Console.WriteLine("SCALAR_WIRE_REFERENCE_PASS bool=256 f64=28672 noncanonical=11");
    }
}

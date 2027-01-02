// HOST_ONLY synthetic scalar slot framing, not compiler integration.
using System;
using System.Buffers.Binary;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Security.Cryptography;

internal static class Program
{
    static void Check(bool ok){if(!ok)throw new InvalidOperationException("slot invariant");}
    static string[] Fields(string m)=>new[]{"atto-scalar-logical-slot-v1","fixture/app",m,
        "atto-llvm-1","llvm-aot-v1","ownership-strict-v1","i64()",m,m,"value"};
    static byte[]? Encode(string[] f)
    {
        if(f.Length!=10)return null;
        using var ms=new MemoryStream();
        Span<byte> length=stackalloc byte[4];
        foreach(var s in f){
            if(s.Length<1||s.Length>256||s.Any(c=>c<32||c>126))return null;
            var b=Encoding.ASCII.GetBytes(s);
            BinaryPrimitives.WriteUInt32BigEndian(length,(uint)b.Length);
            ms.Write(length);ms.Write(b);
        }
        return ms.ToArray();
    }
    static string[]? Decode(ReadOnlySpan<byte> b)
    {
        var result=new string[10];int p=0;
        for(int i=0;i<10;i++){
            if(b.Length-p<4)return null;
            uint n=BinaryPrimitives.ReadUInt32BigEndian(b.Slice(p,4));p+=4;
            if(n<1||n>256||n>(uint)(b.Length-p))return null;
            var field=b.Slice(p,(int)n);
            foreach(byte c in field)if(c<32||c>126)return null;
            result[i]=Encoding.ASCII.GetString(field);p+=(int)n;
        }
        return p==b.Length?result:null;
    }
    static void Main()
    {
        int trunc=0,suffix=0,sub=0;
        foreach(var m in new[]{"cart","tax"}){
            var f=Fields(m);var b=Encode(f)!;
            Check(b.Length==(m=="cart"?141:138));
            Check(Decode(b)!.SequenceEqual(f));
            string hash=Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();
            Check(hash==(m=="cart"?"acf120c1f9e3bb1ee4ac565e97c51d34eea32ea905951e2c7299fd6fc3bd00e3":"7c3009d34ac307a6c621145bdb2fe8df4215e18e8b735611c1357ceb18e40b72"));
            for(int i=0;i<10;i++){var c=(string[])f.Clone();c[i]+="x";Check(!Encode(c)!.SequenceEqual(b));}
            for(int i=0;i<b.Length;i++){Check(Decode(b.AsSpan(0,i)) is null);trunc++;}
            var tail=new byte[b.Length+1];b.CopyTo(tail,0);
            for(int n=0;n<256;n++){tail[^1]=(byte)n;Check(Decode(tail) is null);suffix++;}
            var changed=(byte[])b.Clone();
            for(int i=0;i<b.Length;i++){
                for(int n=0;n<256;n++){
                    changed[i]=(byte)n;var d=Decode(changed);
                    if(d is not null)Check(Encode(d)!.SequenceEqual(changed));sub++;
                }
                changed[i]=b[i];
            }
        }
        var a=Fields("cart");var z=Fields("cart");a[1]="a";a[2]="bc";z[1]="ab";z[2]="c";
        Check(!Encode(a)!.SequenceEqual(Encode(z)!));
        foreach(var invalid in new[]{"",new string('x',257),"é"}){var f=Fields("cart");f[1]=invalid;Check(Encode(f) is null);}
        var longest=Enumerable.Repeat(new string('x',256),10).ToArray();var record=Encode(longest)!;
        Check(record.Length==2600&&Decode(record)!.SequenceEqual(longest));
        Check((trunc,suffix,sub)==(279,512,71424));
        Console.WriteLine($"DOTNET_SLOT_REFERENCE_PASS golden=2 field_changes=20 truncations={trunc} suffixes={suffix} substitutions={sub}");
    }
}

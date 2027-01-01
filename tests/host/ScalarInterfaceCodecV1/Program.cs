// HOST_ONLY independent .NET scalar interface reference, not compiler integration.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

internal static class Program
{
    private static readonly byte[] Magic = Encoding.ASCII.GetBytes("ATTOABI1");
    private static readonly byte[] Domain = Encoding.ASCII.GetBytes("atto.scalar-interface.host.v1\0");
    private sealed record Signature(byte[] Name, byte[] Parameters, byte Result);
    private static void Check(bool ok) { if (!ok) throw new InvalidOperationException("codec invariant failed"); }
    private static bool NameByte(byte b, int i) =>
        (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || b == 95 || (i > 0 && b >= 48 && b <= 57);
    private static bool Parameter(byte b) => b >= 1 && b <= 3;
    private static byte[] Encode(Signature s)
    {
        Check(s.Name.Length is >= 1 and <= 64 && s.Parameters.Length <= 2 && s.Result <= 3);
        Check(s.Name.Select((b,i) => NameByte(b,i)).All(x => x) && s.Parameters.All(Parameter));
        var output = new byte[13+s.Name.Length+s.Parameters.Length];
        Magic.CopyTo(output,0);
        output[8]=1; output[9]=1; output[10]=(byte)s.Name.Length;
        s.Name.CopyTo(output,11);
        output[11+s.Name.Length]=(byte)s.Parameters.Length;
        s.Parameters.CopyTo(output,12+s.Name.Length);
        output[^1]=s.Result;
        return output;
    }
    private static Signature? Decode(ReadOnlySpan<byte> b)
    {
        if (b.Length < 14 || b.Length > 79 || !b[..8].SequenceEqual(Magic) || b[8]!=1 || b[9]!=1) return null;
        int n=b[10];
        if (n<1 || n>64 || b.Length<13+n) return null;
        for(int i=0;i<n;i++) if(!NameByte(b[11+i],i)) return null;
        int k=b[11+n];
        if(k>2 || b.Length!=13+n+k || b[^1]>3) return null;
        for(int i=0;i<k;i++) if(!Parameter(b[12+n+i])) return null;
        return new Signature(b.Slice(11,n).ToArray(),b.Slice(12+n,k).ToArray(),b[^1]);
    }
    private static bool Accepted(ReadOnlySpan<byte> b)
    {
        Signature? s=Decode(b);
        if(s is null) return false;
        Check(b.SequenceEqual(Encode(s)));
        return true;
    }
    private static byte[] Fingerprint(byte[] bytes)
    {
        Check(Accepted(bytes));
        using var h=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        h.AppendData(Domain);h.AppendData(bytes);return h.GetHashAndReset();
    }
    private static string Hex(byte[] b)=>Convert.ToHexString(b).ToLowerInvariant();
    private static void FrameBoundaries()
    {
        int roundtrips=0, prefixes=0, suffixes=0, headers=0;
        for(int n=1;n<=64;n++)
        {
            byte[] name=Enumerable.Repeat((byte)120,n).ToArray();
            for(byte a=0;a<=3;a++) for(byte c=0;c<=3;c++)
            {
                if(a==0 && c!=0) continue;
                byte[] p=a==0?Array.Empty<byte>():c==0?new byte[]{a}:new byte[]{a,c};
                for(byte r=0;r<=3;r++)
                {
                    byte[] b=Encode(new Signature(name,p,r));
                    Check(b.Length==13+n+p.Length && Accepted(b));roundtrips++;
                    for(int len=0;len<b.Length;len++){Check(!Accepted(b.AsSpan(0,len)));prefixes++;}
                    byte[] extended=new byte[b.Length+1];b.CopyTo(extended,0);
                    Check(!Accepted(extended));suffixes++;
                }
            }
            for(int k=0;k<=2;k++)
            {
                byte[] b=Encode(new Signature(name,Enumerable.Repeat((byte)1,k).ToArray(),2));
                foreach(int offset in new[]{10,11+n}) for(int v=0;v<256;v++)
                {
                    if(v==b[offset])continue;
                    byte[] changed=(byte[])b.Clone();changed[offset]=(byte)v;
                    Check(!Accepted(changed));headers++;
                }
            }
        }
        Check((roundtrips,prefixes,suffixes,headers)==(3328,156800,3328,97920));
        Console.WriteLine($"SCALAR_FRAME_BOUNDARIES_PASS roundtrips={roundtrips} prefixes={prefixes} suffixes={suffixes} headers={headers}");
        byte[] record=Encode(new Signature(Enumerable.Repeat((byte)120,64).ToArray(),new byte[]{1,2},3));
        int cases=0,valid=0;
        for(int i=0;i<64;i++) for(int v=0;v<256;v++)
        {
            byte[] changed=(byte[])record.Clone();changed[11+i]=(byte)v;
            bool expected="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_".IndexOf((char)v)>=0 ||
                (i>0 && "0123456789".IndexOf((char)v)>=0);
            Signature? decoded=Decode(changed);
            Check((decoded is not null)==expected);
            if(decoded is not null){Check(decoded.Name[i]==v && changed.SequenceEqual(Encode(decoded)));valid++;}
            cases++;
        }
        Check((cases,valid)==(16384,4022));
        Console.WriteLine($"SCALAR_NAME_ALPHABET_PASS cases={cases} accepted={valid} rejected={cases-valid}");
    }
    private static void Main()
    {
        FrameBoundaries();
        var golden=Encode(new Signature(new byte[]{102},new byte[]{1,2},3));
        Check(Hex(golden)=="4154544f414249310101016602010203");
        Check(Hex(Fingerprint(golden))=="577a7c9f5756166a5093d149875506485450d80e14fa539e8d386fd370343cb5");
        using var vectors=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        using var outcomes=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        int cases=0, mutations=0, valid=0, prefixes=0, suffixes=0;
        byte[] one=new byte[1];
        for(byte a=0;a<=3;a++) for(byte c=0;c<=3;c++)
        {
            if(a==0 && c!=0) continue;
            byte[] p=a==0?Array.Empty<byte>():c==0?new byte[]{a}:new byte[]{a,c};
            for(byte r=0;r<=3;r++)
            {
                byte[] b=Encode(new Signature(Encoding.ASCII.GetBytes("atto_scalar_probe"),p,r));
                vectors.AppendData(b); vectors.AppendData(Fingerprint(b)); cases++;
                for(int n=0;n<b.Length;n++){Check(!Accepted(b.AsSpan(0,n)));prefixes++;}
                byte[] tail=new byte[b.Length+1];b.CopyTo(tail,0);
                for(int n=0;n<256;n++){tail[^1]=(byte)n;Check(!Accepted(tail));suffixes++;}
                byte[] changed=(byte[])b.Clone();
                for(int i=0;i<b.Length;i++)
                {
                    for(int n=0;n<256;n++)
                    {
                        changed[i]=(byte)n;
                        one[0]=Accepted(changed)?(byte)1:(byte)0;
                        outcomes.AppendData(one);mutations++;valid+=one[0];
                    }
                    changed[i]=b[i];
                }
            }
        }
        Check((cases,mutations,valid,prefixes,suffixes)==(52,420864,56256,1644,13312));
        Check(Accepted(Encode(new Signature(Enumerable.Repeat((byte)120,64).ToArray(),new byte[]{1,3},2))));
        string vd=Hex(vectors.GetHashAndReset()),od=Hex(outcomes.GetHashAndReset());
        Check(vd=="629d1fb38f24e71a760a6960b7b91362772616e68c6fee257b168e8b6e980329");
        Check(od=="01428de1dd0491bd8dee5c1a63187c8d0a58ac1ef9917077139bebf2e603796a");
        Console.WriteLine($"HOST_ONLY signatures={cases} mutations={mutations} accepted={valid} prefixes={prefixes} suffixes={suffixes}");
        Console.WriteLine($"vectors={vd}\noutcomes={od}\nDOTNET_SCALAR_CODEC_PARITY_PASS");
    }
}

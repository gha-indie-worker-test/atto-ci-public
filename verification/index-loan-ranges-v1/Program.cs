using System;
using Atto.Cil.Compiler;
static class IndexLoanRangesProof
{
    static void Require(bool condition){if(!condition)throw new Exception("geometry oracle mismatch");}
    static void Main()
    {
        FieldLanes();
        ulong layouts=0,cases=0,separated=0,bytePairs=0;
        for(ulong n=1;n<=5;n++)for(ulong s=1;s<=5;s++)
        for(ulong o=0;o<s;o++)for(ulong w=1;w<=s-o;w++)
        {
            var a=IndexLoanLayoutV1.Create(3,n,s,o,w) ?? throw new Exception("layout");
            layouts++;
            for(ulong lo=0;lo<n;lo++)for(ulong hi=lo+1;hi<=n;hi++)
            for(ulong l=0;l<n;l++)for(ulong h=l+1;h<=n;h++)
            {
                bool overlap=false;
                for(ulong i=lo;i<hi;i++)for(ulong j=l;j<h;j++)
                {
                    ulong x=3+i*s+o,y=3+j*s+o;
                    Require(a.FieldBytes(i)==(x,x+w));
                    Require(a.FieldBytes(j)==(y,y+w));
                    for(ulong p=x;p<x+w;p++)for(ulong q=y;q<y+w;q++){bytePairs++;overlap|=p==q;}
                }
                bool? d=a.RangesDisjoint(lo,hi,l,h);
                Require(d==!overlap);cases++;if(d==true)separated++;
            }
        }
        const ulong cap=1UL<<32,max=ulong.MaxValue;
        (ulong,ulong,ulong,ulong,ulong)[] malformed={
            (0,0,1,0,1),(0,1,0,0,1),(0,1,1,0,0),(0,1,1,1,1),
            (0,1,1,max,2),(0,max,2,0,1),(max,1,1,0,1),(cap-1,1,2,0,1),
            (cap,1,1,0,1),(0,1,2,0,3)};
        foreach(var (b,n,s,o,w) in malformed)Require(IndexLoanLayoutV1.Create(b,n,s,o,w)==null);
        var edge=IndexLoanLayoutV1.Create(cap-6,2,3,1,2) ?? throw new Exception("edge");
        Require(edge.FieldBytes(1)==(cap-2,cap));Require(edge.FieldBytes(2)==null);
        (ulong,ulong)[] ranges={(0,0),(2,1),(0,3),(max,max)};
        foreach(var (lo,hi) in ranges)
        {
            Require(edge.RangesDisjoint(0,1,lo,hi)==null);
            Require(edge.RangesDisjoint(lo,hi,0,1)==null);
        }
        Require(edge.RangesDisjoint(0,1,1,2)==true);Require(edge.RangesDisjoint(0,1,0,1)==false);
        var full=IndexLoanLayoutV1.Create(0,cap,1,0,1) ?? throw new Exception("full");
        Require(full.FieldBytes(cap-1)==(cap-1,cap));Require(full.FieldBytes(cap)==null);
        Require(layouts==175&&cases==12985&&separated==3920&&bytePairs==317044);
        Console.WriteLine($"layouts={layouts} cases={cases} separated={separated} bytePairs={bytePairs}");
    }
    static void FieldLanes()
    {
        ulong cases=0,separated=0;
        for(ulong n=1;n<=4;n++)for(ulong s=1;s<=5;s++)
        for(ulong o=0;o<s;o++)for(ulong w=1;w<=s-o;w++)
        {
            var a=IndexLoanLayoutV1.Create(3,n,s,o,w) ?? throw new Exception("layout");
            for(ulong p=0;p<s;p++)for(ulong q=1;q<=s-p;q++)
            for(ulong lo=0;lo<n;lo++)for(ulong hi=lo+1;hi<=n;hi++)
            for(ulong l=0;l<n;l++)for(ulong h=l+1;h<=n;h++)
            {
                var bytes=new System.Collections.Generic.HashSet<ulong>();
                for(ulong i=lo;i<hi;i++)for(ulong x=0;x<w;x++)bytes.Add(3+i*s+o+x);
                bool overlap=false;
                for(ulong j=l;j<h;j++)for(ulong x=0;x<q;x++)overlap|=bytes.Contains(3+j*s+p+x);
                bool? actual=a.FieldRangesDisjoint(lo,hi,p,q,l,h);
                Require(actual==!overlap);cases++;if(actual==true)separated++;
            }
        }
        var edge=IndexLoanLayoutV1.Create(0,2,4,0,2) ?? throw new Exception("edge");
        Require(edge.FieldRangesDisjoint(0,1,0,0,1,2)==null);
        Require(edge.FieldRangesDisjoint(0,1,4,1,1,2)==null);
        Require(edge.FieldRangesDisjoint(0,1,ulong.MaxValue,2,1,2)==null);
        Require(edge.FieldRangesDisjoint(0,1,2,2,1,1)==null);
        Require(edge.FieldRangesDisjoint(0,3,2,2,1,2)==null);
        Require(edge.FieldRangesDisjoint(0,2,2,2,0,2)==true);
        Require(edge.FieldRangesDisjoint(0,2,1,2,0,2)==false);
        var last=IndexLoanLayoutV1.Create((1UL<<32)-4,1,4,0,2) ?? throw new Exception("last");
        Require(last.FieldRangesDisjoint(0,1,2,2,0,1)==true);
        Require(cases==54166&&separated==27230);
        Console.WriteLine($"fieldCases={cases} separated={separated}");
    }
}

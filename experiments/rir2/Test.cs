using System;
using System.Numerics;
static class Test
{
    public delegate void Step(Span<ulong> slots);
    static void Reject(Step step,ulong[] input)
    {
        var before=(ulong[])input.Clone();
        try { step(input); }
        catch(ArgumentException) { if(input.AsSpan().SequenceEqual(before)) return; }
        throw new Exception("invalid state or partial write");
    }
    public static void Check(int width,int n,Step forward,Step inverse)
    {
        ulong mask=ulong.MaxValue>>(64-width);
        Reject(forward,new ulong[n-1]);
        Reject(inverse,new ulong[n+1]);
        if(width<64) {
            ulong[] invalid=new ulong[n]; invalid[^1]=mask+1; invalid[0]=1;
            Reject(forward,invalid); Reject(inverse,invalid);
        }
        for(int k=0;k<128;k++)
        {
            var input=new ulong[n];
            for(int j=0;j<n;j++)
                input[j]=k==0?mask:k==1?(ulong)j:unchecked((ulong)(k*n+j)*0x9e3779b97f4a7c15UL)&mask;
            var want=(ulong[])input.Clone();
            for(int i=0;i<(n==16?256:n+4);i++)
            {
                int d=i%n,s=(i+1)%n;
                BigInteger a=want[d],b=want[s];
                switch(i%4) {
                    case 0: want[d]=(ulong)((a+b)&mask); break;
                    case 1: want[d]=(ulong)((a-b)&mask); break;
                    case 2: want[d]^=want[s]; break;
                    case 3: (want[d],want[s])=(want[s],want[d]); break;
                }
            }
            var v=(ulong[])input.Clone();
            forward(v);
            if(!v.AsSpan().SequenceEqual(want)) throw new Exception("forward");
            inverse(v);
            if(!v.AsSpan().SequenceEqual(input)) throw new Exception("inverse");
            inverse(v); forward(v);
            if(!v.AsSpan().SequenceEqual(input)) throw new Exception("reverse order");
        }
    }
}

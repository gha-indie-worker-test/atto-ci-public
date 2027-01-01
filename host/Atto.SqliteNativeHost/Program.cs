using Atto.SqliteNativeHost;

static class Program
{
    private static int assertions;
    private static readonly byte[] Digest = new byte[32];
    private static void Require(bool ok)
    {
        assertions++;
        if (!ok) throw new InvalidOperationException($"assertion {assertions}");
    }
    private static void Equal(FencedHost.Mutation m, int gate, int store, long version, long seq) =>
        Require(m == new FencedHost.Mutation(gate,store,version,seq));
    private static void Expect<T>(Action a) where T:Exception
    {
        try { a(); } catch (T) { assertions++; return; }
        throw new InvalidOperationException($"expected {typeof(T).Name}");
    }
    private static void RaceFence(string path)
    {
        using var old = new FencedHost(path,1,2,1,3,4);
        Equal(old.Put("op",Digest,"k",0,[1,2,3],2,4),0,0,1,1);
        Equal(old.Put("op",Digest,"k",0,[1,2,3],2,4),0,1,1,1);
        Expect<ArgumentException>(()=>old.Put("a\0b",Digest,"k",0,[],2,4));
        Expect<ArgumentException>(()=>old.Put("a",Digest,"k",long.MaxValue,[],2,4));
        Expect<ArgumentException>(()=>old.Put("a",Digest,"k",0,[],0,4));
        Expect<FencedHost.NativeFailure>(()=>{using var foreign=new FencedHost(path,8,2,2,4,5);});
        Expect<FencedHost.NativeFailure>(()=>{using var stale=new FencedHost(path,1,2,1,4,5);});
        using var next = new FencedHost(path,1,2,2,4,5);
        Equal(old.Put("stale",Digest,"k",1,[],2,4),4,10,0,0);
        Equal(next.Put("op",Digest,"k",0,[1,2,3],2,4),0,1,1,1);
        Equal(next.Put("op",Digest,"k",0,[9],2,4),0,3,0,0);
        Equal(next.Put("too-large",Digest,"k",1,[1,2],2,4),0,9,0,0);
        Equal(next.Put("new",Digest,"k",1,[7],2,4),0,0,2,2);
        Equal(next.Put("full",Digest,"k",2,[],2,4),0,9,0,0);
        next.Dispose();
        next.Dispose();
        Expect<ObjectDisposedException>(()=>next.Put("closed",Digest,"k",2,[],2,4));
        using var last = new FencedHost(path,1,2,3,5,6);
        Equal(last.Put("new",Digest,"k",1,[7],2,4),0,1,2,2);
    }

    // Independent bounded serial oracle: four actions, depth four. Every edge
    // exercises actual persistent SQLite through the C# interop boundary.
    private static void Trace(string path, int code)
    {
        using var host = new FencedHost(path,1,2,1,3,4);
        var receipts = new Dictionary<string,(long Expected, byte Payload, long Sequence)>();
        long version = 0;
        for (int depth=0; depth<4; depth++,code/=4)
        {
            int action=code%4;
            string id=action<2?"a":action==2?"b":"c";
            long expected=action<2?0:action==2?1:2;
            byte payload=action==1?(byte)9:(byte)1;
            int status;
            long v=0,seq=0;
            if (receipts.TryGetValue(id,out var receipt))
            {
                bool same=receipt.Expected==expected&&receipt.Payload==payload;
                status=same?1:3;
                if(same){v=receipt.Expected+1;seq=receipt.Sequence;}
            }
            else if(expected!=version){status=2;v=version;}
            else if(receipts.Count>=2){status=9;}
            else
            {
                status=0;version++;v=version;seq=version;
                receipts.Add(id,(expected,payload,seq));
            }
            Equal(host.Put(id,Digest,"k",expected,[payload],2,2),0,status,v,seq);
        }
    }
    public static async Task Main()
    {
        string dir=Path.Combine(Path.GetTempPath(),"atto-dotnet-sqlite-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            RaceFence(Path.Combine(dir,"fence.db"));
            int before=assertions;
            for(int i=0;i<256;i++) Trace(Path.Combine(dir,$"trace-{i}.db"),i);
            await Console.Out.WriteLineAsync($"PASS .NET native SQLite mutation: 256 traces, {assertions-before} transitions, {assertions} total assertions");
        }
        finally { Directory.Delete(dir,true); }
    }
}

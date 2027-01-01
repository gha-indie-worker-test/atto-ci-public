using System;
using System.Threading;
namespace Ores.Net.Runtime;

// Bounded synchronous Array<int> backing for explicit compiled profile.
// Full 248 requested bytes charged before access, no raw pointer escapes.
// Thread-confined; use explicit using. Not a general collection ABI.
public sealed class GrowingArrayBackingV1 : IDisposable {
    private readonly MultiPoolScopedAllocationV1 scope;
    private readonly Thread owner=Thread.CurrentThread;
    private readonly int budget;
    private int len,cap=1,baseCell,used=1;
    private bool closed;
    private GrowingArrayBackingV1(MultiPoolScopedAllocationV1 scope,int budget) {
        this.scope=scope;this.budget=budget;
    }
    public static GrowingArrayBackingV1? TryOpen(MultiPoolReservationLedgerV1 ledger,int budget) {
        return Open(ledger,budget,0);
    }
    // Internal fault points mirror Java's restricted native backing profile.
    internal static GrowingArrayBackingV1? Open(MultiPoolReservationLedgerV1 ledger,int budget,int fail) {
        if(budget<8||budget>248||fail<0||fail>2)return null;
        var scope=MultiPoolScopedAllocationV1.Open(ledger,new ulong?[]{248,null},fail==1?1:0);
        if(scope is null)return null;
        try {
            if(fail==2)throw new InvalidOperationException("injected array publication failure");
            return new GrowingArrayBackingV1(scope,budget);
        } catch(Exception failure) {
            try {scope.Dispose();}
            catch(Exception cleanup) {
                throw new AggregateException("array construction and cleanup failed",failure,cleanup);
            }
            throw;
        }
    }
    private void Check(){
        if(Thread.CurrentThread!=owner||closed)throw new InvalidOperationException("inactive array backing");
    }
    private long ReadCell(int cell){
        ulong v=0;
        for(int j=0;j<8;j++)v|=(ulong)scope.Read(0,(nuint)(8*cell+j))<<(8*j);
        return unchecked((long)v);
    }
    private void WriteCell(int cell,long v){
        for(int j=0;j<8;j++)scope.Write(0,(nuint)(8*cell+j),unchecked((byte)((ulong)v>>(8*j))));
    }
    public int Size(){Check();return len;}
    public bool ValidIndex(long i){Check();return i>=0&&i<len;}
    public long Get(long i){if(!ValidIndex(i))throw new ArgumentOutOfRangeException(nameof(i));return ReadCell(baseCell+(int)i);}
    public void Set(long i,long v){if(!ValidIndex(i))throw new ArgumentOutOfRangeException(nameof(i));WriteCell(baseCell+(int)i,v);}
    public bool Add(long v){
        Check();
        if(len==cap){
            if(cap==16)return false;
            int next=2*cap,end=used+next;
            if(end>31||8*end>budget)return false;
            for(int j=0;j<cap;j++){WriteCell(used+j,ReadCell(baseCell+j));WriteCell(baseCell+j,0);}
            baseCell=used;used=end;cap=next;
        }
        WriteCell(baseCell+len,v);len++;return true;
    }
    public void Dispose(){
        if(Thread.CurrentThread!=owner)throw new InvalidOperationException("foreign thread");
        if(closed)return;
        closed=true; // quarantine on cleanup failure; never resume access
        for(int j=0;j<31;j++)WriteCell(j,0);
        scope.Dispose();
    }
}

// Bounded sequential refinement of the actual managed fence. Same 11^5 words
// and two preserved ticket identities as Forge #795 / LLVM #1719.
// Managed Advance collapses routine denials to false; model categories are
// checked via observable state, not claimed as distinct runtime status codes.
using Ores.Net.Runtime;
using Fence = Ores.Net.Runtime.SelectContinuationFence;

static class Program
{
    const int Words = 161051, Depth = 5, Alphabet = 11;
    enum Admission { Accepted, Closed, Capacity }
    enum Advance { Advanced, Closed, Stale, Retained, Exhausted }
    static void Need(bool ok, string why) { if (!ok) throw new InvalidOperationException(why); }
    sealed class Model(ulong initial)
    {
        public ulong Generation = initial;
        public bool Closed;
        public readonly bool[] Issued = new bool[2], Pending = new bool[2], Held = new bool[2];
        public static int Count(bool[] a) => (a[0]?1:0)+(a[1]?1:0);
        public Admission Admit(int i)
        {
            if (Closed) return Admission.Closed;
            if (Count(Pending)+Count(Held)==1) return Admission.Capacity;
            Issued[i]=Pending[i]=true; return Admission.Accepted;
        }
        public bool Claim(int i) { if (!Pending[i]) return false; Pending[i]=false; Held[i]=true; return true; }
        public bool Cancel(int i) { if (!Pending[i]) return false; Pending[i]=false; return true; }
        public bool Release(int i) { if (!Held[i]) return false; Held[i]=false; return true; }
        public Advance Step(ulong expected)
        {
            if (Closed) return Advance.Closed;
            if (expected!=Generation) return Advance.Stale;
            if (Count(Held)!=0) return Advance.Retained;
            if (Generation==ulong.MaxValue) return Advance.Exhausted;
            Generation++; Array.Clear(Pending); return Advance.Advanced;
        }
        public bool Close() { if (Closed) return false; Closed=true; Array.Clear(Pending); return true; }
    }
    static Admission Register(Fence f, ulong generation, out Fence.Ticket? ticket)
    {
        ticket=null;
        try { ticket=f.Register(generation); return Admission.Accepted; }
        catch (InvalidOperationException e) when(e.Message=="Continuation fence is closed") { return Admission.Closed; }
        catch (InvalidOperationException e) when(e.Message=="Continuation physical capacity exhausted") { return Admission.Capacity; }
    }
    static void Check(Fence f, Model m, Fence.Ticket?[] t, Fence.Execution?[] e)
    {
        Need(f.Generation==m.Generation && f.Closed==m.Closed,"generation/close");
        Need(f.PendingTickets==Model.Count(m.Pending)&&f.Executing==Model.Count(m.Held),"physical counts");
        Need(f.PendingTickets+f.Executing<=1,"capacity");
        Need(f.RetirementReady==(m.Closed&&Model.Count(m.Pending)==0&&Model.Count(m.Held)==0),"retirement");
        for(int i=0;i<2;i++) {
            Need((t[i]?.Active==true)==m.Pending[i],"ticket identity");
            Need((e[i]?.Active==true)==m.Held[i],"lease identity");
        }
    }
    static void Exhaustive(ulong initial)
    {
        int transitions=0,reused=0,stale=0,exhausted=0,retained=0;
        for(int code=0;code<Words;code++) {
            int digits=code;var f=new Fence(initial,1);var m=new Model(initial);
            var t=new Fence.Ticket?[2];var e=new Fence.Execution?[2];
            Check(f,m,t,e);
            for(int j=0;j<Depth;j++) {
                int op=digits%Alphabet;digits/=Alphabet;
                if(op<2) {
                    if(!m.Issued[op]) {
                        bool prior=m.Issued[1-op];var expected=m.Admit(op);
                        var got=Register(f,m.Generation,out var ticket);
                        Need(got==expected,"admission");
                        if(expected==Admission.Accepted) {t[op]=ticket;if(prior)reused++;}
                        else Need(ticket is null,"denied admission returned ticket");
                    }
                } else if(op<4) {
                    int i=op-2;bool wasStale=m.Issued[i]&&!m.Pending[i];
                    bool expected=m.Claim(i);var got=f.TryClaim(t[i]);
                    Need((got is not null)==expected,"claim");
                    if(expected)e[i]=got;
                    if(wasStale&&!expected)stale++;
                } else if(op<6) {int i=op-4;Need((t[i]?.Close()??false)==m.Cancel(i),"cancel");}
                else if(op<8) {int i=op-6;Need((e[i]?.Close()??false)==m.Release(i),"release");}
                else if(op<10) {
                    ulong requested=op==8?m.Generation:m.Generation-1;
                    var expected=m.Step(requested);bool overflow=false,advanced=false;
                    try { advanced=f.Advance(requested); }
                    catch(OverflowException ex) when(ex.Message=="Actor generation exhausted") {overflow=true;}
                    Need(overflow==(expected==Advance.Exhausted)&&advanced==(expected==Advance.Advanced),"advance");
                    if(expected==Advance.Exhausted)exhausted++;
                    if(expected==Advance.Retained)retained++;
                } else Need(f.Close()==m.Close(),"close");
                transitions++;Check(f,m,t,e);
            }
            f.Close();foreach(var lease in e)lease?.Close();Need(f.RetirementReady,"cleanup");
        }
        Need(transitions==Words*Depth&&reused>0&&stale>0&&retained>0,"coverage");
        Need((initial==ulong.MaxValue-1)==(exhausted>0),"boundary coverage");
        Console.WriteLine($"GENERATION_MODEL_PASS initial={(initial==1?"one":"near_max")} words={Words} transitions={transitions} reused={reused} stale_claims={stale} exhausted={exhausted} retained={retained}");
    }
    static void Directed()
    {
        var f=new Fence(1,1);var peer=new Fence(1,1);
        var old=f.Register(1);Need(peer.TryClaim(old) is null,"foreign ticket admitted");
        Need(old.Close(),"cancel");var current=f.Register(1);
        Need(!old.Close()&&f.TryClaim(old) is null&&current.Active,"same-generation reuse");
        Need(f.Advance(1)&&!current.Active,"advance");
        var next=f.Register(2);Need(!current.Close()&&f.TryClaim(current) is null&&next.Active,"cross-generation reuse");
        var lease=f.TryClaim(next)??throw new InvalidOperationException("claim");
        Need(!f.Advance(2),"retained advance");
        Need(f.Close()&&!f.RetirementReady,"premature retirement");
        Need(lease.Close()&&!lease.Close()&&f.RetirementReady,"one-shot release");
        var boundary=new Fence(ulong.MaxValue,1);var last=boundary.Register(ulong.MaxValue);
        bool overflow=false;
        try{boundary.Advance(ulong.MaxValue);}catch(OverflowException ex) when(ex.Message=="Actor generation exhausted"){overflow=true;}
        Need(overflow&&last.Active&&boundary.Generation==ulong.MaxValue,"exhaustion changed state");
        bool denied=false;
        try{boundary.Register(ulong.MaxValue-1);}catch(InvalidOperationException ex) when(ex.Message=="stale actor generation"){denied=true;}
        Need(denied&&last.Active,"stale registration");
        Need(boundary.Close()&&boundary.RetirementReady,"boundary close");
        Console.WriteLine("GENERATION_DIRECTED_PASS cases=3");
    }
    static void Main(){Exhaustive(1);Exhaustive(ulong.MaxValue-1);Directed();}
}

// Bounded host reference; not a production capability API.
internal static class Program
{
    private readonly record struct State(long Version,long A,long B)
    {
        internal long Stamp(int o)=>o==0?A:B;
        internal int Active=>(A>0?1:0)+(B>0?1:0);
    }
    private sealed record Receipt(object Realm,int Owner,long Stamp);
    private sealed class Ledger
    {
        private readonly object gate=new(),realm=new();
        private readonly long limit;
        private State state;
        internal Ledger(long l,State s){Require(l>0&&s.Version>=0&&s.Version<=l&&s.A>=0&&s.B>=0&&s.A<=s.Version&&s.B<=s.Version&&(s.A==0||s.B==0||s.A!=s.B)&&s.Active<=l-s.Version);limit=l;state=s;}
        internal State Read(){lock(gate)return state;}
        internal Receipt Make(int o,long stamp)=>new(realm,o,stamp);
        internal Receipt? Apply(int op,int o,Receipt? h,bool fits)
        {
            if(o<0||o>1)return null;
            lock(gate)
            {
                var s=state;bool auth=h is not null&&ReferenceEquals(h.Realm,realm)&&h.Owner==o&&h.Stamp>0&&h.Stamp==s.Stamp(o);
                long slack=limit-s.Version-s.Active;
                bool ok=op switch{0=>s.Stamp(o)==0&&fits&&slack>=2,1=>auth&&fits&&slack>=1,2=>auth,_=>false};
                if(!ok)return null;
                long v=checked(s.Version+1),next=op==2?0:v;
                state=o==0?new(v,next,s.B):new(v,s.A,next);
                return Make(o,v);
            }
        }
    }
    private static void Require(bool ok){if(!ok)throw new InvalidOperationException("owner budget invariant");}
    private static void Main()
    {
        long cases=0,accepted=0,denied=0;
        for(long l=1;l<=16;l++)for(long v=0;v<=l;v++)for(long a=0;a<=v;a++)for(long b=0;b<=v;b++)
        {
            State initial=new(v,a,b);int n=initial.Active;if((a>0&&a==b)||n>l-v)continue;
            for(int op=0;op<3;op++)for(int o=0;o<2;o++)for(int owner=0;owner<2;owner++)for(long h=0;h<=v+1;h++)for(int realm=0;realm<2;realm++)for(int f=0;f<2;f++)
            {
                var x=new Ledger(l,initial);Receipt r=realm==1?x.Make(owner,h):new(new object(),owner,h);
                bool auth=realm==1&&owner==o&&h>0&&h==initial.Stamp(o);
                bool expected=op==0?initial.Stamp(o)==0&&f==1&&v+n+2<=l:op==1?auth&&f==1&&v+n+1<=l:auth;
                var result=x.Apply(op,o,r,f==1);Require((result is not null)==expected);var after=x.Read();cases++;
                if(expected){accepted++;long next=op==2?0:v+1;Require(after==(o==0?new State(v+1,next,b):new State(v+1,a,next)));if(op!=0){Require(x.Apply(2,o,r,false) is null);Require(x.Read()==after);}}
                else{denied++;Require(after==initial);}
                Require(after.Active<=l-after.Version);
            }
        }
        long m=long.MaxValue;var boundary=new Ledger(m,new(m-2,m-3,m-2));var ra=boundary.Make(0,m-3);var rb=boundary.Make(1,m-2);
        Require(boundary.Apply(1,0,ra,true) is null);Require(boundary.Apply(2,0,ra,false) is not null);Require(boundary.Apply(2,0,ra,false) is null);Require(boundary.Apply(2,1,rb,false) is not null);Require(boundary.Read()==new State(m,0,0));
        for(int i=0;i<128;i++)
        {
            var x=new Ledger(4,new(0,0,0));var h=x.Apply(0,0,null,true)??throw new InvalidOperationException("reservation");
            using var barrier=new Barrier(2);Receipt? a=null,b=null;
            var t=new Thread(()=>{barrier.SignalAndWait();a=x.Apply(2,0,h,false);});
            var u=new Thread(()=>{barrier.SignalAndWait();b=x.Apply(2,0,h,false);});
            t.Start();u.Start();t.Join();u.Join();
            Require((a is not null)!=(b is not null));Require(x.Read()==new State(2,0,0));
        }
        Require(cases==2663424&&accepted==63020&&denied==2600404);
        Console.WriteLine($"CBC_OWNER_BUDGET_PASS cases={cases} accepted={accepted} denied={denied} races=128");
    }
}

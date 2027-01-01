using Ores.Net.Runtime;
using Config = Ores.Net.Runtime.ReadyPolicyStateV1.Config;
using Deadline = Ores.Net.Runtime.ReadyPolicyStateV1.Deadline;
using Kind = Ores.Net.Runtime.ReadyPolicyStateV1.DeadlineKind;

static void Check(bool condition)
{
    if (!condition) throw new InvalidOperationException("Ready policy mismatch");
}
long traces = 0, transitions = 0;
for (long r = 0; r <= 3; r++)
for (long p = r == 0 ? 0 : 1; p <= (r == 0 ? 0 : 4); p++)
for (long b = 0; b <= r; b++)
for (long cd = 0; cd <= 2; cd++)
for (long lim = 0; lim <= 2; lim++)
{
    var cfg = new Config(r,p,b,cd,lim);
    for (int seq = 0; seq < 729; seq++)
    {
        var state = new ReadyPolicyStateV1(cfg,3);
        var times = new List<long>();
        long now = 0, credit = b*p;
        int digits = seq;
        bool ReadyAt(long t)
        {
            long n = 0;
            foreach (long x in times) if (t-x < p) n++;
            return (lim == 0 || times.Count < lim) &&
                (times.Count == 0 || t-times[^1] >= cd) &&
                (r == 0 || n < r) &&
                (b == 0 || Math.Min(b*p,credit+r*(t-now)) >= p);
        }
        Deadline Expected()
        {
            if (lim != 0 && times.Count >= lim) return new(Kind.Exhausted,0);
            for (long t = now; t <= now+8; t++)
                if (ReadyAt(t)) return new(t == now ? Kind.Ready : Kind.Future,t);
            throw new InvalidOperationException("small domain deadline");
        }
        for (int j = 0; j < 6; j++, digits /= 3)
        {
            Check(state.NextEligible(now) == Expected());
            switch (digits % 3)
            {
                case 0: now++; if (b != 0) credit = Math.Min(b*p,credit+r); break;
                case 1:
                    bool expected = ReadyAt(now);
                    Check(state.TryCommit(now,true) == expected);
                    if (expected) { times.Add(now); if (b != 0) credit -= p; }
                    break;
                default: Check(!state.TryCommit(now,false)); break;
            }
            Check(state.NextEligible(now) == Expected());
            transitions++;
        }
        traces++;
    }
}
long m = long.MaxValue;
var s = new ReadyPolicyStateV1(new(100,1000,20,0,0),128);
var sibling = new ReadyPolicyStateV1(new(100,1000,20,0,0),128);
for (int i = 0; i < 20; i++) Check(s.TryCommit(0,true));
Check(s.NextEligible(0) == new Deadline(Kind.Future,10));
Check(sibling.TryCommit(0,true));
for (long t = 10; t <= 800; t+=10) Check(s.TryCommit(t,true));
Check(s.NextEligible(999) == new Deadline(Kind.Future,1000));
Check(s.TryCommit(1000,true));
Check(s.NextEligible(999).Kind == Kind.Invalid);
var late = new ReadyPolicyStateV1(new(1,2,0,0,0),1);
Check(late.TryCommit(m-1,true) && late.NextEligible(m).Kind == Kind.OutOfRange);
var exact = new ReadyPolicyStateV1(new(1,1,0,0,0),1);
Check(exact.TryCommit(m-1,true) && exact.NextEligible(m-1) == new Deadline(Kind.Future,m));
Check(exact.NextEligible(m) == new Deadline(Kind.Ready,m));
var huge = new ReadyPolicyStateV1(new(3,m/2,2,0,0),3);
Check(huge.TryCommit(0,true) && huge.TryCommit(0,true) && huge.TryCommit(m,true));
var once = new ReadyPolicyStateV1(new(0,0,0,0,1),1);
Check(!once.TryCommit(0,false) && once.TryCommit(0,true) && once.NextEligible(m).Kind == Kind.Exhausted);
bool rejected = false;
try { _ = new ReadyPolicyStateV1(new(3,m,2,0,0),3); }
catch (ArgumentOutOfRangeException) { rejected = true; }
Check(rejected);
Check(traces == 242757 && transitions == 1456542);
Console.WriteLine($"READY_POLICY_HOST_PASS traces={traces} transitions={transitions} deadlines={transitions*2}");

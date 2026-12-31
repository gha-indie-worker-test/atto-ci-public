// Independently authored host reference; not guest lowering or worker admission.
public final class PlacementPolicyReference {
    static final long MAX = 0xffff_ffffL;
    static final long INVALID = -1, DECLARATION = -2, SINGLE = -3, UNSUPPORTED = -4;
    enum Affinity { DEFAULT, UNBOUND, PREFER_WORKER, PREFER_CPU, PIN_WORKER, PIN_THREAD, PIN_CPU, DEDICATED }
    static boolean single(Affinity a) { return a.ordinal() >= Affinity.PIN_WORKER.ordinal(); }
    static long plan(long declaration, long tenant, long global, long healthy,
                     long fixed, boolean pool, boolean serial, Affinity affinity, int capabilities) {
        for (long n : new long[]{declaration, tenant, global, healthy, fixed})
            if (n < 0 || n > MAX) return INVALID;
        if (declaration == 0 || (!pool && fixed == 0) || (pool && fixed != 0)) return INVALID;
        if (!pool && fixed > declaration) return DECLARATION;
        if ((serial || single(affinity)) && (pool || fixed != 1)) return SINGLE;
        if (affinity.ordinal() >= 2 && (capabilities & (1 << (affinity.ordinal() - 2))) == 0)
            return UNSUPPORTED;
        return Math.min(pool ? declaration : fixed, Math.min(tenant, Math.min(global, healthy)));
    }
    static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    public static void main(String[] args) {
        int cases = 0, rejected = 0, supported = 0;
        for (int d=1; d<=4; d++) for (int t=0; t<=4; t++)
        for (int g=0; g<=4; g++) for (int h=0; h<=4; h++)
        for (int r=1; r<=5; r++) for (boolean serial : new boolean[]{false,true})
        for (boolean pin : new boolean[]{false,true}) {
            long expected = r>d ? DECLARATION : (serial||pin)&&r!=1 ? SINGLE : Math.min(r,Math.min(t,Math.min(g,h)));
            long actual = plan(d,t,g,h,r,false,serial,pin?Affinity.PIN_WORKER:Affinity.UNBOUND,63);
            check(actual==expected); cases++; if(actual<0) rejected++;
        }
        for (Affinity a : Affinity.values()) for(int mask=0; mask<64; mask++) {
            long p = plan(4,4,4,4,1,false,false,a,mask);
            boolean allowed = a.ordinal()<2 || (mask & (1 << (a.ordinal()-2))) != 0;
            check(p==(allowed?1:UNSUPPORTED)); supported++;
        }
        check(plan(MAX,MAX,MAX,MAX,0,true,false,Affinity.UNBOUND,0)==MAX);
        check(plan(MAX,MAX,MAX,0,0,true,false,Affinity.UNBOUND,0)==0);
        check(plan(MAX,MAX,MAX,MAX,0,true,true,Affinity.UNBOUND,0)==SINGLE);
        check(plan(MAX,MAX,MAX,MAX,0,true,false,Affinity.PIN_CPU,63)==SINGLE);
        check(plan(MAX,MAX,MAX,MAX,MAX+1,false,false,Affinity.UNBOUND,0)==INVALID);
        check(plan(1,1,1,1,0,false,false,Affinity.DEFAULT,0)==INVALID);
        check(plan(1,1,1,1,1,true,false,Affinity.DEFAULT,0)==INVALID);
        System.out.printf("ceiling=%d denied=%d capability=%d boundary=7%n",cases,rejected,supported);
    }
}

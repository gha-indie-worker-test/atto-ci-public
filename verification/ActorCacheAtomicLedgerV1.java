// Standalone managed reference: two caller-owned slots; not an Atto runtime.
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicInteger;

public final class ActorCacheAtomicLedgerV1 {
    static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    static final class Ledger {
        final AtomicLong word = new AtomicLong();
        final int cap;
        final long max;
        Ledger(int cap, long max) {
            check(cap >= 0 && cap <= 65535 && max >= 0 && max <= 0xffffffffL);
            this.cap = cap; this.max = max;
        }
        static long version(long w) { return w >>> 32; }
        static int slot(long w, int i) { return (int)((w >>> (16*i)) & 65535); }
        boolean change(int i, int n, boolean reserve) {
            if (i < 0 || i >= 2 || n <= 0 || n > cap) return false;
            for (;;) {
                long old = word.get(), v = version(old);
                int a = slot(old,0), b = slot(old,1), own = slot(old,i);
                int live = (a != 0 ? 1 : 0) + (b != 0 ? 1 : 0);
                check(v <= max && a+b <= cap && max-v >= live);
                if (v == max) return false;
                if (reserve) {
                    if (own != 0 || n > cap-a-b || max-v-live < 2) return false;
                } else if (own != n) return false;
                long mask = 65535L << (16*i);
                long next = ((v+1)<<32) | ((old & 0xffffffffL) & ~mask) | ((long)(reserve?n:0) << (16*i));
                if (word.compareAndSet(old,next)) return true;
            }
        }
    }
    public static void main(String[] args) throws InterruptedException {
        int cases=0;
        for(int cap=0;cap<=8;cap++) for(int max=0;max<=8;max++)
          for(int v=0;v<=max;v++) for(int a=0;a<=cap;a++) for(int b=0;b<=cap-a;b++) {
            int live=(a!=0?1:0)+(b!=0?1:0);
            if(max-v<live) continue;
            long initial=((long)v<<32)|((long)b<<16)|a;
            for(int i=0;i<2;i++) for(int n=0;n<=cap+1;n++) for(boolean reserve:new boolean[]{false,true}) {
                Ledger l=new Ledger(cap,max); l.word.set(initial);
                int own=i==0?a:b;
                boolean expected=n>0 && n<=cap && v<max && (reserve?
                    own==0 && a+b+n<=cap && v+live+2<=max:own==n);
                check(l.change(i,n,reserve)==expected);
                long w=l.word.get();
                if(!expected) check(w==initial);
                else { check(Ledger.version(w)==v+1); check(Ledger.slot(w,i)==(reserve?n:0)); check(Ledger.slot(w,1-i)==(i==0?b:a)); }
                cases++;
            }
          }
        Ledger l=new Ledger(3,400000); AtomicInteger completed=new AtomicInteger();
        Thread[] threads=new Thread[2];
        for(int i=0;i<2;i++) { final int slot=i; threads[i]=new Thread(()->{
            for(int k=0;k<50000;k++) { while(!l.change(slot,2,true)) Thread.yield(); check(l.change(slot,2,false)); completed.incrementAndGet(); }
        }); threads[i].start(); }
        for(Thread t:threads) t.join();
        check(completed.get()==100000 && l.word.get()==(200000L<<32));
        Ledger end=new Ledger(3,0xffffffffL); end.word.set(0xfffffffdL<<32);
        check(end.change(0,3,true)); check(!end.change(1,1,true)); check(end.change(0,3,false)); check(!end.change(0,1,true));
        check(end.word.get()==(0xffffffffL<<32));
        System.out.println("exhaustive_cases="+cases+" concurrent_cycles="+completed.get());
    }
}

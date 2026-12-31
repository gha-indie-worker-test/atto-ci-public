import java.math.BigInteger;
import java.util.SplittableRandom;
import java.util.concurrent.atomic.AtomicLong;

/** Host-only parity reference for unsigned 64-bit cumulative CPU accounting. */
public final class TenantCpuArithmeticProbe {
    private static final long NS_PER_MS = 1_000_000L;
    private static final BigInteger MAX = BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE);
    private static BigInteger unsigned(long value) { return new BigInteger(Long.toUnsignedString(value)); }
    static long satAdd(long a, long b) {
        return Long.compareUnsigned(b, ~a) > 0 ? -1L : a + b;
    }
    static boolean exceeds(long elapsed, long budget) {
        if (budget == 0) return false;
        long q = Long.divideUnsigned(elapsed, NS_PER_MS);
        int cmp = Long.compareUnsigned(q, budget);
        return cmp > 0 || (cmp == 0 && Long.remainderUnsigned(elapsed, NS_PER_MS) != 0);
    }
    private static void charge(AtomicLong total, long delta) {
        long prior;
        do { prior = total.get(); } while (!total.compareAndSet(prior, satAdd(prior, delta)));
    }
    private static void check(long a, long b) {
        if (!unsigned(satAdd(a,b)).equals(unsigned(a).add(unsigned(b)).min(MAX))) throw new AssertionError("saturation");
        boolean expected = b != 0 && unsigned(a).compareTo(unsigned(b).multiply(BigInteger.valueOf(NS_PER_MS))) > 0;
        if (exceeds(a,b) != expected) throw new AssertionError("threshold");
    }
    private static void race(AtomicLong total) throws InterruptedException {
        Thread[] workers = new Thread[8];
        for (int i=0; i<workers.length; i++) {
            workers[i] = new Thread(() -> { for (int j=0; j<10_000; j++) charge(total,1); });
            workers[i].start();
        }
        for (Thread t : workers) t.join();
    }
    public static void main(String[] args) throws InterruptedException {
        long[] edges = {0,1,999999,1000000,1000001,Long.MAX_VALUE,Long.MIN_VALUE,-2,-1};
        long cases=0;
        for(long a:edges) for(long b:edges) {check(a,b);cases++;}
        SplittableRandom rng=new SplittableRandom(271828);
        for(int i=0;i<100_000;i++) {check(rng.nextLong(),rng.nextLong());cases++;}
        for(long b=1;b<=1000;b++) for(long d=-2;d<=2;d++) {check(b*NS_PER_MS+d,b);cases++;}
        AtomicLong total=new AtomicLong();race(total);if(total.get()!=80000)throw new AssertionError("lost charge");
        total.set(-40001L);race(total);if(total.get()!=-1L)throw new AssertionError("wrapped charge");
        System.out.println("PASS: "+cases+" arithmetic pairs; 160000 concurrent charges");
    }
}

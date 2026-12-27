// HOST_REFERENCE_ONLY: not an Atto compiler execution.
import java.math.BigInteger;
import java.util.LinkedHashSet;
import java.util.Random;

public final class CheckedI64Multiply {
    private static final BigInteger MIN = BigInteger.valueOf(Long.MIN_VALUE);
    private static final BigInteger MAX = BigInteger.valueOf(Long.MAX_VALUE);
    private static long checked, accepted, rejected;
    private static long magnitude(long x) { return x < 0 ? -x : x; }
    private static boolean admits(long a, long b) {
        long m = magnitude(a), n = magnitude(b);
        long limit = (a ^ b) < 0 ? Long.MIN_VALUE : Long.MAX_VALUE;
        return n == 0 || Long.compareUnsigned(m, Long.divideUnsigned(limit, n)) <= 0;
    }
    private static void test(long a, long b) {
        BigInteger exact = BigInteger.valueOf(a).multiply(BigInteger.valueOf(b));
        boolean expected = exact.compareTo(MIN) >= 0 && exact.compareTo(MAX) <= 0;
        if (admits(a,b) != expected) throw new AssertionError("admission: " + a + "," + b);
        boolean intrinsic = true;
        long actual = 0;
        try { actual = Math.multiplyExact(a,b); }
        catch (ArithmeticException e) { intrinsic = false; }
        if (intrinsic != expected) throw new AssertionError("intrinsic admission");
        if (expected) {
            long p = magnitude(a) * magnitude(b);
            long bits = (a ^ b) < 0 ? -p : p;
            if (bits != exact.longValueExact() || actual != bits) throw new AssertionError("value");
            accepted++;
        } else rejected++;
        checked++;
    }
    public static void main(String[] args) {
        var edge = new LinkedHashSet<Long>();
        edge.add(Long.MIN_VALUE); edge.add(Long.MAX_VALUE); edge.add(0L);
        for (int k=0; k<63; k++) for (long d=-1; d<=1; d++) {
            long x=(1L<<k)+d; edge.add(x); edge.add(-x);
        }
        for (long a:edge) for (long b:edge) test(a,b);
        var random = new Random(0x4154544fL);
        for (int i=0;i<32768;i++) {
            long a=random.nextLong(), b=random.nextLong();
            test(a,b); test(a,b>>(i%64));
        }
        if (accepted==0 || rejected==0) throw new AssertionError("missing coverage");
        System.out.printf("HOST_REFERENCE_ONLY checked=%d accepted=%d rejected=%d%n", checked,accepted,rejected);
    }
}

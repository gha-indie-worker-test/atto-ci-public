import atto.interop.fixture.ForeignMath;
import java.math.BigInteger;
class ForeignMathReference {
    public static void main(String[] args) {
        long[] domain = {Long.MIN_VALUE, Long.MIN_VALUE / 3 - 1, Long.MIN_VALUE / 3, -42, -1, 0, 1, 7, 42, Long.MAX_VALUE / 3, Long.MAX_VALUE / 3 + 1, Long.MAX_VALUE};
        int ok = 0, overflow = 0;
        for (long a : domain) for (long b : domain) {
            BigInteger product = BigInteger.valueOf(a).multiply(BigInteger.valueOf(3));
            BigInteger sum = product.add(BigInteger.valueOf(b));
            boolean valid = product.bitLength() <= 63 && sum.bitLength() <= 63;
            try {
                long result = ForeignMath.combine(a, b);
                if (!valid || result != sum.longValueExact()) throw new AssertionError("mismatch");
                ok++;
            } catch (ArithmeticException ex) {
                if (valid) throw new AssertionError("unexpected overflow", ex);
                overflow++;
            }
        }
        if (ForeignMath.combine(11,9) != 42) throw new AssertionError("guest result");
        System.out.println("FOREIGN_JAVA_REFERENCE_PASS valid="+ok+" overflow="+overflow+" total="+(ok+overflow));
    }
}

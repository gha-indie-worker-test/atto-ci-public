// Host reference only; no Atto compiler output is exercised.
import java.io.BufferedReader;
import java.io.InputStreamReader;

public final class CheckedI64PowerOfTwo {
    private static String pair(boolean ok, long bits) {
        return (ok ? "1 " : "0 ") + Long.toUnsignedString(ok ? bits : 0L);
    }
    public static void main(String[] args) throws Exception {
        try (var in = new BufferedReader(new InputStreamReader(System.in))) {
            for (String line; (line = in.readLine()) != null;) {
                String[] fields = line.split(" ", -1);
                if (fields.length != 2) throw new IllegalArgumentException("bad input");
                long x = Long.parseLong(fields[0]);
                long k = Long.parseLong(fields[1]);
                if (k < 0 || k > 62) {
                    System.out.println("0 0 0 0");
                    continue;
                }
                int shift = (int) k;
                long bits = x << shift;
                boolean admit = (bits >> shift) == x;
                boolean refAdmit = true;
                long refBits = 0;
                try { refBits = Math.multiplyExact(x, 1L << shift); }
                catch (ArithmeticException overflow) { refAdmit = false; }
                System.out.println(pair(admit, bits) + " " + pair(refAdmit, refBits));
            }
        }
    }
}

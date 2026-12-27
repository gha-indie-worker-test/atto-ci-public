// Candidate host reference only. Not an Atto compiler or guest ABI.
import java.io.BufferedReader;
import java.io.InputStreamReader;
public final class CheckedShiftReference {
    static long checkedShift(int x, int n) {
        if (n < 0 || n > 31) return 0;
        long wide = (long)x << n;
        if (wide < Integer.MIN_VALUE || wide > Integer.MAX_VALUE) return 0;
        return (1L << 32) | Integer.toUnsignedLong((int)wide);
    }
    public static void main(String[] args) throws Exception {
        try (var in = new BufferedReader(new InputStreamReader(System.in))) {
            for (String line; (line = in.readLine()) != null;) {
                String[] words = line.split(" ", -1);
                if (words.length != 2) throw new IllegalArgumentException("expected two operands");
                System.out.println(checkedShift(Integer.parseInt(words[0]), Integer.parseInt(words[1])));
            }
        }
    }
}

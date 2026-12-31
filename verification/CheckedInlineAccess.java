// JVM executable reference only; not an Atto compiler or Native Image proof.
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.HexFormat;

public final class CheckedInlineAccess {
    private static final long LIMIT = 1L << 32;
    private static long checkedStart(long base, long extent, long offset, long width) {
        // Extent is parsed as unsigned u64; negative Java longs exceed LIMIT.
        if (extent < 0 || extent > LIMIT || base > LIMIT - extent ||
                width == 0 || offset > extent || width > extent - offset) return LIMIT;
        return base + offset;
    }
    private static long u32(String text) {
        return Integer.toUnsignedLong(Integer.parseUnsignedInt(text));
    }
    private static String memory(long offset, long width, long value) {
        byte[] bytes = new byte[64];
        Arrays.fill(bytes, (byte) 0xa5);
        ByteBuffer b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        boolean ok = (width == 1 || width == 2 || width == 4 || width == 8) &&
                offset % width == 0 && checkedStart(0, bytes.length, offset, width) != LIMIT;
        long read = 0;
        if (ok) {
            int i = Math.toIntExact(offset);
            switch ((int) width) {
                case 1 -> { b.put(i, (byte) value); read = Byte.toUnsignedLong(b.get(i)); }
                case 2 -> { b.putShort(i, (short) value); read = Short.toUnsignedLong(b.getShort(i)); }
                case 4 -> { b.putInt(i, (int) value); read = Integer.toUnsignedLong(b.getInt(i)); }
                case 8 -> { b.putLong(i, value); read = b.getLong(i); }
                default -> throw new AssertionError("invalid admitted width");
            }
        }
        return (ok ? "1:" : "0:") + Long.toUnsignedString(read) + ":" + HexFormat.of().formatHex(bytes);
    }
    public static void main(String[] args) throws Exception {
        try (var input = new BufferedReader(new InputStreamReader(System.in));
             var out = new PrintWriter(System.out)) {
            String line;
            while ((line = input.readLine()) != null) {
                String[] p = line.split(" ", -1);
                if (p.length == 5 && p[0].equals("g")) {
                    out.println(checkedStart(u32(p[1]), Long.parseUnsignedLong(p[2]), u32(p[3]), u32(p[4])));
                } else if (p.length == 4 && p[0].equals("m")) {
                    out.println(memory(u32(p[1]), u32(p[2]), Long.parseUnsignedLong(p[3])));
                } else throw new IllegalArgumentException("unknown reference input");
            }
            if (out.checkError()) throw new IllegalStateException("output failed");
        }
    }
}

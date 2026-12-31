// Standalone host wire reference. No CONTROL authority or runtime integration.
import java.io.*;
import java.util.*;

public final class SupervisorControlWireProbe {
    private record Notice(UUID child, long childGeneration, UUID parent,
                          long parentGeneration, long sequence, int reason) {
        Notice {
            if (child.equals(new UUID(0,0)) || parent.equals(new UUID(0,0)) ||
                child.equals(parent) || childGeneration == 0 || parentGeneration == 0 ||
                sequence == 0 || reason < 1 || reason > 4) throw new IllegalArgumentException("shape");
        }
    }
    private static final class Reader {
        private final byte[] b;
        private int pos;
        Reader(byte[] input) {
            if (input.length < 43 || input.length > 67) throw new IllegalArgumentException("size");
            b = input.clone();
        }
        int get() {
            if (pos == b.length) throw new IllegalArgumentException("short");
            return b[pos++] & 255;
        }
        void expect(int n) { if (get() != n) throw new IllegalArgumentException("tag"); }
        long bits(int n) { long x = 0; while (n-- > 0) x = (x << 8) | get(); return x; }
        long unsigned() {
            int m = get();
            if (m > 0 && m < 128) return m;
            int n = switch(m) { case 204 -> 1; case 205 -> 2; case 206 -> 4; case 207 -> 8;
                default -> throw new IllegalArgumentException("uint tag"); };
            long x = bits(n);
            long min = switch(n) { case 1 -> 128L; case 2 -> 256L; case 4 -> 65536L; default -> 4294967296L; };
            if (Long.compareUnsigned(x, min) < 0) throw new IllegalArgumentException("nonminimal");
            return x;
        }
        UUID id() { expect(196); expect(16); return new UUID(bits(8),bits(8)); }
    }
    private static Notice decode(byte[] bytes) {
        Reader r = new Reader(bytes);
        r.expect(152); r.expect(1); r.expect(1);
        Notice v = new Notice(r.id(),r.unsigned(),r.id(),r.unsigned(),r.unsigned(),r.get());
        if (r.pos != r.b.length) throw new IllegalArgumentException("trailing");
        return v;
    }
    private static void bits(ByteArrayOutputStream b,long x,int n) {
        for (int i=n-1;i>=0;i--) b.write((int)(x >>> (8*i)) & 255);
    }
    private static void uint(ByteArrayOutputStream b,long x) {
        if (Long.compareUnsigned(x,128L)<0) { b.write((int)x); return; }
        int n = Long.compareUnsigned(x,256L)<0 ? 1 : Long.compareUnsigned(x,65536L)<0 ? 2 :
            Long.compareUnsigned(x,4294967296L)<0 ? 4 : 8;
        b.write(switch(n) { case 1 -> 204; case 2 -> 205; case 4 -> 206; default -> 207; });
        bits(b,x,n);
    }
    private static void id(ByteArrayOutputStream b,UUID x) {
        b.write(196); b.write(16); bits(b,x.getMostSignificantBits(),8); bits(b,x.getLeastSignificantBits(),8);
    }
    private static byte[] encode(Notice v) {
        var b = new ByteArrayOutputStream(67);
        b.write(152); b.write(1); b.write(1); id(b,v.child()); uint(b,v.childGeneration());
        id(b,v.parent()); uint(b,v.parentGeneration()); uint(b,v.sequence()); b.write(v.reason());
        return b.toByteArray();
    }
    private static UUID uuid(String h) {
        if (h.length()!=32) throw new AssertionError("fixture id");
        return new UUID(Long.parseUnsignedLong(h.substring(0,16),16), Long.parseUnsignedLong(h.substring(16),16));
    }
    public static void main(String[] args) throws IOException {
        var hex = HexFormat.of();
        int accepted=0,rejected=0;
        try (var in = new BufferedReader(new InputStreamReader(System.in,java.nio.charset.StandardCharsets.US_ASCII))) {
            for (String line;(line=in.readLine())!=null;) {
                String[] p=line.split("\\t",-1);
                byte[] raw=hex.parseHex(p[1]);
                if (p[0].equals("R") && p.length==2) {
                    try { decode(raw); } catch (IllegalArgumentException expected) { rejected++; continue; }
                    throw new AssertionError("accepted invalid "+p[1]);
                }
                if (!p[0].equals("A") || p.length!=8) throw new AssertionError("fixture");
                var expected = new Notice(uuid(p[2]),Long.parseUnsignedLong(p[3]),uuid(p[4]),
                    Long.parseUnsignedLong(p[5]),Long.parseUnsignedLong(p[6]),Integer.parseInt(p[7]));
                if (!decode(raw).equals(expected) || !Arrays.equals(raw,encode(expected)))
                    throw new AssertionError("mismatch "+p[1]);
                accepted++;
            }
        }
        if (accepted<12 || rejected<12) throw new AssertionError("incomplete corpus");
        System.out.printf("JAVA_HOST_REFERENCE_ONLY accepted=%d rejected=%d%n",accepted,rejected);
    }
}

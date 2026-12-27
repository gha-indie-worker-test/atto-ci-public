// HOST_MODEL_ONLY: Java ByteBuffer reference; not Atto-generated JVM code.
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;

public final class FlattenedLayoutReference {
    static final int[] OFF = {0, 8, 16}, WIDTH = {1, 8, 4};
    static final long[] PATTERNS = {0, 1, 0x55, 0xaa, Long.MAX_VALUE, -1};
    static boolean store(ByteBuffer b, long capacity, long count, long index, int field, long value) {
        if (capacity < 0 || capacity > b.capacity() || count < 0 || index < 0 || index >= count || field < 0 || field >= 3 || count > capacity / 24) return false;
        int width = WIDTH[field];
        if (width < 8 && value >>> (width * 8) != 0) return false;
        int p = Math.toIntExact(index * 24 + OFF[field]);
        switch (field) {
            case 0: b.put(p, (byte)value); break;
            case 1: b.putLong(p, value); break;
            case 2: b.putInt(p, (int)value); break;
            default: throw new AssertionError();
        }
        return true;
    }
    static void require(boolean ok) { if (!ok) throw new AssertionError(); }
    static long[][] init(ByteBuffer b) {
        for (int j = 0; j < b.capacity(); j++) b.put(j, (byte)0xa5);
        long[][] rows = new long[3][3];
        for (int i = 0; i < 3; i++) {
            rows[i] = new long[]{i+1, -1L-i, 0x12345678L+i};
            for (int f = 0; f < 3; f++) require(store(b,72,3,i,f,rows[i][f]));
        }
        return rows;
    }
    static void check(ByteBuffer b, long[][] rows) {
        for (int i = 0; i < 3; i++) {
            int p = 24*i;
            require(Byte.toUnsignedLong(b.get(p)) == rows[i][0]);
            require(b.getLong(p+8) == rows[i][1]);
            require(Integer.toUnsignedLong(b.getInt(p+16)) == rows[i][2]);
            for (int j=1;j<8;j++) require(b.get(p+j)==(byte)0xa5);
            for (int j=20;j<24;j++) require(b.get(p+j)==(byte)0xa5);
        }
    }
    static void run(ByteBuffer b) {
        int passed=0;
        b.order(ByteOrder.LITTLE_ENDIAN);
        for(int i=0;i<3;i++) for(int f=0;f<3;f++) for(long v:PATTERNS) {
            long[][] rows=init(b);
            if(f==0) v &= 255; if(f==2) v &= 0xffffffffL;
            rows[i][f]=v; require(store(b,72,3,i,f,v)); check(b,rows); passed++;
        }
        long[][] rows=init(b);
        long[][] denies={{72,3,-1,0,0},{72,3,3,0,0},{72,3,Long.MAX_VALUE,0,0},{72,3,0,3,0},{72,3,0,0,256},{72,3,0,2,4294967296L},{71,3,0,1,0},{72,Long.MAX_VALUE,0,1,0},{72,0,0,1,0}};
        for(long[] d:denies) { require(!store(b,d[0],d[1],d[2],(int)d[3],d[4])); check(b,rows); passed++; }
        require(passed==63); System.out.println("HOST_MODEL_ONLY java cases="+passed+" direct="+b.isDirect());
    }
    public static void main(String[] args) { run(ByteBuffer.allocate(72)); run(ByteBuffer.allocateDirect(72)); }
}

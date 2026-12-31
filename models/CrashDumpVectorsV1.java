// Independent JVM host codec for the fixed-size candidate; not guest execution.
import java.io.*;
import java.nio.*;
import java.util.*;
import java.util.zip.CRC32;
public class CrashDumpVectorsV1 {
    static final int N=78;
    static final byte[] BUILD=new byte[32];
    static { for(int i=0;i<32;i++) BUILD[i]=(byte)(i+1); }
    record Result(int status,long actor,long generation) {}
    static int crc(byte[] b,int off,int len){var c=new CRC32();c.update(b,off,len);return (int)c.getValue();}
    static Result fail(int s){return new Result(s,7,9);}
    static Result decode(byte[] b){
        if(b.length<N)return fail(0);
        if(b.length!=N)return fail(1);
        var v=ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
        if(v.getInt(0)!=0x31445441 || v.getInt(4)!=0x201)return fail(1);
        for(int i=0;i<2;i++){int o=40+15*i;if(b[o]!=i+1||v.getShort(o+1)!=8||v.getInt(o+11)!=crc(b,o,11))return fail(1);}
        if(v.getInt(70)!=0x454e4f44||v.getInt(74)!=crc(b,0,74))return fail(1);
        if(!Arrays.equals(b,8,40,BUILD,0,32))return fail(2);
        return new Result(3,v.getLong(43),v.getLong(58));
    }
    static byte[] encode(long a,long g){
        byte[] b=new byte[N];var v=ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
        v.putInt(0,0x31445441);v.putInt(4,0x201);System.arraycopy(BUILD,0,b,8,32);
        long[] values={a,g};for(int i=0;i<2;i++){int o=40+15*i;b[o]=(byte)(i+1);v.putShort(o+1,(short)8);v.putLong(o+3,values[i]);v.putInt(o+11,crc(b,o,11));}
        v.putInt(70,0x454e4f44);v.putInt(74,crc(b,0,74));return b;
    }
    public static void main(String[] args)throws IOException{
        var reader=new BufferedReader(new InputStreamReader(System.in));String line;int count=0,positive=0;
        while((line=reader.readLine())!=null){String[] p=line.split(" ",-1);if(p.length!=4)throw new AssertionError("shape");
            var expected=new Result(Integer.parseInt(p[0]),Long.parseUnsignedLong(p[1]),Long.parseUnsignedLong(p[2]));byte[] data=HexFormat.of().parseHex(p[3]);
            if(!decode(data).equals(expected))throw new AssertionError("decode at "+count);
            if(expected.status()==3){if(!Arrays.equals(data,encode(expected.actor(),expected.generation())))throw new AssertionError("encode at "+count);positive++;}count++;
        }
        if(count!=66543||positive!=49)throw new AssertionError("count "+count);
        System.out.println(count+" decode vectors; "+positive+" byte-identical encodes");
    }
}

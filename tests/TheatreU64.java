import java.math.BigInteger;
import java.util.Random;
public class TheatreU64 {
    static BigInteger u(long n) { return new BigInteger(Long.toUnsignedString(n)); }
    static long refill(long cap,long bal,long ticks,long rate) {
        if (Long.compareUnsigned(bal,cap)>0) throw new IllegalArgumentException("balance");
        long room=cap-bal;
        if(rate==0) return bal;
        if(Long.compareUnsigned(ticks,Long.divideUnsigned(room,rate))>0) return cap;
        return bal+ticks*rate;
    }
    static void verify(long cap,long bal,long ticks,long rate) {
        long expected=u(bal).add(u(ticks).multiply(u(rate))).min(u(cap)).longValue();
        if(refill(cap,bal,ticks,rate)!=expected) throw new AssertionError("refill mismatch");
    }
    public static void main(String[] args){
        long[] v={0,1,2,3,0xffffffffL,0x100000000L,Long.MAX_VALUE,Long.MIN_VALUE,-2,-1};
        int n=0;
        for(long a:v)for(long b:v)if(Long.compareUnsigned(b,a)<=0)for(long c:v)for(long d:v){verify(a,b,c,d);n++;}
        Random r=new Random(0x12345678);
        for(int i=0;i<100000;i++){
            long cap=r.nextLong(),bal=r.nextLong(),ticks=r.nextLong(),rate=r.nextLong();
            if(Long.compareUnsigned(bal,cap)>0)bal=cap;
            if(i%3==0){ticks&=0xffff;rate&=0xffff;}else if(i%3==1){ticks&=0xffffffffL;rate&=0xffffffffL;}
            verify(cap,bal,ticks,rate);n++;
        }
        try{refill(1,2,1,1);throw new AssertionError("invalid balance accepted");}catch(IllegalArgumentException expected){}
        System.out.println(n+" cases passed; invalid balance rejected");
    }
}

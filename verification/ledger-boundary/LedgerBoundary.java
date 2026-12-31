import dev.atto.runtime.memory.MultiPoolReservationLedgerV1;
import java.math.BigInteger;
import java.util.Arrays;
public final class LedgerBoundary {
    static final long[] V={0,1,2,Long.MAX_VALUE,Long.MIN_VALUE,-2,-1};
    static BigInteger wide(long n){return new BigInteger(Long.toUnsignedString(n));}
    static void req(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args){
        int accepted=0,denied=0;
        for(long c0:V)for(long c1:V)for(long a0:V)for(long a1:V)for(int mask=0;mask<4;mask++){
            boolean[] sel={(mask&1)!=0,(mask&2)!=0};
            long d0=sel[0]?a0:0,d1=sel[1]?a1:0;
            boolean ok=mask!=0&&wide(d0).compareTo(wide(c0))<=0&&wide(d1).compareTo(wide(c1))<=0;
            var l=new MultiPoolReservationLedgerV1(new long[]{c0,c1},1);
            long t=l.reserve(sel,new long[]{a0,a1});long[] out=new long[2];
            req((t!=0)==ok);req(l.snapshot_into(out));req(Arrays.equals(out,ok?new long[]{d0,d1}:new long[2]));
            if(ok){accepted++;req(l.reserve(sel,new long[2])==0);req(l.acknowledge_reclaim(t));req(!l.acknowledge_reclaim(t));req(l.snapshot_into(out)&&Arrays.equals(out,new long[2]));}
            else denied++;
        }
        System.out.printf("LEDGER_BOUNDARY_PASS accepted=%d denied=%d%n",accepted,denied);
    }
}

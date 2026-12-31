import dev.atto.runtime.memory.MultiPoolReservationLedgerV1;
import java.math.BigInteger;
import java.util.Arrays;
public final class LedgerTwoSlots {
    static final long[] V={0,1,2,Long.MIN_VALUE,-1};
    static BigInteger wide(long n){return new BigInteger(Long.toUnsignedString(n));}
    static void req(boolean b){if(!b)throw new AssertionError();}
    static boolean[] sel(int m){return new boolean[]{(m&1)!=0,(m&2)!=0};}
    static long[] debit(long a,long b,int m){return new long[]{(m&1)!=0?a:0,(m&2)!=0?b:0};}
    static boolean fits(long[] used,long[] charge,long[] cap,int m){
        return m!=0&&wide(used[0]).add(wide(charge[0])).compareTo(wide(cap[0]))<=0&&wide(used[1]).add(wide(charge[1])).compareTo(wide(cap[1]))<=0;
    }
    static void counts(MultiPoolReservationLedgerV1 l,long[] want){long[] out=new long[2];req(l.snapshot_into(out)&&Arrays.equals(out,want));}
    public static void main(String[] args){
        long histories=0,secondAccepted=0,both=0;
        for(long c0:V)for(long c1:V)for(long a0:V)for(long a1:V)for(long b0:V)for(long b1:V)for(int m=0;m<4;m++)for(int n=0;n<4;n++){
            long[] cap={c0,c1},zero={0,0},x=debit(a0,a1,m),y=debit(b0,b1,n);
            var l=new MultiPoolReservationLedgerV1(cap,2);
            boolean ok1=fits(zero,x,cap,m);long t=l.reserve(sel(m),new long[]{a0,a1});req((t!=0)==ok1);
            long[] u=ok1?x:zero;counts(l,u);
            boolean ok2=fits(u,y,cap,n);long v=l.reserve(sel(n),new long[]{b0,b1});req((v!=0)==ok2);
            long[] w=ok2?new long[]{u[0]+y[0],u[1]+y[1]}:u;counts(l,w);
            if(ok2)secondAccepted++;
            if(ok1&&ok2){both++;req(t!=v);req(l.reserve(sel(3),zero)==0);counts(l,w);}
            if((histories&1)==0){
                if(ok1){req(l.acknowledge_reclaim(t));req(!l.acknowledge_reclaim(t));counts(l,ok2?y:zero);}
                if(ok2)req(l.acknowledge_reclaim(v));
            }else{
                if(ok2){req(l.acknowledge_reclaim(v));req(!l.acknowledge_reclaim(v));counts(l,u);}
                if(ok1)req(l.acknowledge_reclaim(t));
            }
            counts(l,zero);long z=l.reserve(sel(3),zero);req(z!=0&&z!=t&&z!=v);
            req(!l.acknowledge_reclaim(t)&&!l.acknowledge_reclaim(v));req(l.acknowledge_reclaim(z));counts(l,zero);histories++;
        }
        System.out.printf("LEDGER_TWO_SLOTS_PASS histories=%d second_accepted=%d both=%d%n",histories,secondAccepted,both);
    }
}

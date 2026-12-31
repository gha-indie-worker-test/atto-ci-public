// Host reference with preallocated primitive slot arrays. Handles are caller-owned indices.
import java.io.*;
import java.util.StringTokenizer;
public final class SlotPool {
    final long[] version=new long[3], payload=new long[3];
    final int[] pins=new int[3], handles={-1,-1};
    int current=0;
    SlotPool(long v,long p){version[0]=v;payload[0]=p;}
    synchronized String op(int kind,int h,long expected,long value,boolean valid){
        int s=current; String result="ok";
        switch(kind){
            case 0: break;
            case 1: if(handles[h]!=-1) result="occupied"; else {handles[h]=current;pins[current]++;} break;
            case 2: if(handles[h]==-1) result="empty"; else {pins[handles[h]]--;handles[h]=-1;} break;
            case 3: if(handles[h]==-1) result="empty"; else s=handles[h]; break;
            case 4:
                if(!valid) result="invalid";
                else if(expected!=version[current]) result="stale";
                else if(version[current]==-1L) result="exhausted";
                else {
                    int free=-1;for(int i=0;i<3;i++)if(i!=current&&pins[i]==0){free=i;break;}
                    if(free<0)result="full";else{version[free]=version[current]+1;payload[free]=value;current=free;s=free;}
                }break;
            default:throw new AssertionError();
        }
        return result+","+Long.toUnsignedString(version[s])+","+Long.toUnsignedString(payload[s]);
    }
    public static void main(String[] args)throws IOException{
        BufferedReader in=new BufferedReader(new InputStreamReader(System.in));
        PrintWriter out=new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)));
        SlotPool pool=null;String line;
        while((line=in.readLine())!=null){StringTokenizer t=new StringTokenizer(line);int op=Integer.parseInt(t.nextToken());int h=Integer.parseInt(t.nextToken());long v=Long.parseUnsignedLong(t.nextToken()),p=Long.parseUnsignedLong(t.nextToken());boolean valid=t.nextToken().equals("1");
            if(op==5){pool=new SlotPool(v,p);out.println("reset,"+Long.toUnsignedString(v)+","+Long.toUnsignedString(p));}
            else out.println(pool.op(op,h,v,p,valid));
        }out.flush();
    }
}

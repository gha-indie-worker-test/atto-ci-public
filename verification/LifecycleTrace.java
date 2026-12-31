// Sequential host reference; logical collection only, not a Java GC guarantee.
import java.io.*;
import java.util.*;
public final class LifecycleTrace {
  final boolean[] ops=new boolean[2]; final int[] handles={-1,-1};
  final long[] generation=new long[2], version=new long[3], payload=new long[3];
  int current=0; boolean retired=false,allocated=true;
  LifecycleTrace(long seed){Arrays.fill(generation,seed);}
  String step(int k,int i,int j,long v,long p){
    String s="ok";long x=0,y=0;int slot=-1;
    switch(k){
      case 1: if(ops[i])s="occupied";else if(retired)s="rejected";else ops[i]=true;break;
      case 2: if(!ops[i])s="empty";else ops[i]=false;break;
      case 3: if(!ops[i])s="empty";else {s="rejected";if(!retired)for(int h=0;h<2;h++)if(handles[h]<0&&generation[h]!=-1L){handles[h]=current;generation[h]++;s="ok";x=h;y=generation[h];break;}}break;
      case 4: if(handles[i]<0)s="empty";else handles[i]=-1;break;
      case 5: if(ops[i])slot=current;else s="empty";break;
      case 6: if(handles[i]>=0)slot=handles[i];else s="empty";break;
      case 7: if(!ops[i])s="empty";else if(retired)s="retired";else if(v!=version[current])s="stale";else if(v==-1L)s="exhausted";else {s="full";for(int z=0;z<3;z++)if(z!=current&&z!=handles[0]&&z!=handles[1]){version[z]=v+1;payload[z]=p;current=z;s="ok";break;}}break;
      case 8: retired=true;break;
      case 9: if(ops[i]&&p!=0&&v!=0&&generation[j]==v&&handles[j]>=0)slot=handles[j];else s="empty";break;
      default:throw new AssertionError();
    }
    if(slot>=0){x=version[slot];y=payload[slot];}
    if(retired&&!ops[0]&&!ops[1]&&handles[0]<0&&handles[1]<0)allocated=false;
    return s+","+Long.toUnsignedString(x)+","+Long.toUnsignedString(y)+","+(allocated?0:1);
  }
  public static void main(String[] args)throws IOException{
    var in=new BufferedReader(new InputStreamReader(System.in));var out=new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)));LifecycleTrace t=null;String line;
    while((line=in.readLine())!=null){var a=new StringTokenizer(line);int k=Integer.parseInt(a.nextToken()),i=Integer.parseInt(a.nextToken()),j=Integer.parseInt(a.nextToken());long v=Long.parseUnsignedLong(a.nextToken()),p=Long.parseUnsignedLong(a.nextToken());if(k==0){t=new LifecycleTrace(v);out.println("reset,0,0,0");}else out.println(t.step(k,i,j,v,p));}out.flush();
  }
}

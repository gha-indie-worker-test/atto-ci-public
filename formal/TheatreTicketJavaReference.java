import java.util.*;
public final class TheatreTicketJavaReference {
    record Slot(int epoch, int phase, int mask) {}
    record State(boolean closed, int f0, int f1, Slot a, Slot b) {
        Slot slot(int i) { return i == 0 ? a : b; }
        State put(int i, Slot p, int x, int y) { return new State(closed,x,y,i==0?p:a,i==1?p:b); }
        String key() { return (closed?1:0)+","+f0+","+f1+","+a.epoch+","+a.phase+","+a.mask+","+b.epoch+","+b.phase+","+b.mask; }
    }
    record Action(String op,int slot,int epoch,int arg) {}
    record Outcome(State s,String result) {}
    static final State INIT=new State(false,1,1,new Slot(0,0,0),new Slot(0,0,0));
    static boolean bit(int mask,int i) { return (mask & (1<<i))!=0; }
    static Outcome apply(State s,Action a) {
        if(a.op.equals("close")) return s.closed?new Outcome(s,"REJECTED"):new Outcome(new State(true,s.f0,s.f1,s.a,s.b),"CLOSED");
        Slot p=s.slot(a.slot); int x=s.f0,y=s.f1;
        if(a.op.equals("reserve")) {
            if(s.closed||p.phase!=0||p.epoch>=2||a.arg<1||a.arg>3||(bit(a.arg,0)&&x==0)||(bit(a.arg,1)&&y==0)) return new Outcome(s,"REJECTED");
            return new Outcome(s.put(a.slot,new Slot(p.epoch+1,1,a.arg),x-(bit(a.arg,0)?1:0),y-(bit(a.arg,1)?1:0)),"RESERVED");
        }
        if(p.epoch!=a.epoch) return new Outcome(s,"REJECTED");
        if(a.op.equals("commit")&&p.phase==1&&!s.closed) return new Outcome(s.put(a.slot,new Slot(p.epoch,2,p.mask),x,y),"COMMITTED");
        if(a.op.equals("cancel")&&p.phase==1) return new Outcome(s.put(a.slot,new Slot(p.epoch,0,0),x+(bit(p.mask,0)?1:0),y+(bit(p.mask,1)?1:0)),"CANCELLED");
        if(a.op.equals("settle")&&p.phase==2&&bit(p.mask,a.arg)) {
            int m=p.mask&~(1<<a.arg); return new Outcome(s.put(a.slot,new Slot(p.epoch,m==0?0:2,m),x+(a.arg==0?1:0),y+(a.arg==1?1:0)),s.closed?"DISCARDED":"DELIVERED");
        }
        return new Outcome(s,"REJECTED");
    }
    static int rank(State s) { int n=0; for(Slot p:List.of(s.a,s.b)) if(p.phase!=0) n+=(p.phase==1?1:0)+Integer.bitCount(p.mask); return n; }
    static void require(boolean b) { if(!b) throw new IllegalStateException("invariant"); }
    static void check(State s,Action a,Outcome o) {
        State t=o.s; boolean accepted=!o.result.equals("REJECTED");
        require(accepted||s.equals(t)); require(!s.closed||!accepted||rank(t)<rank(s));
        for(int i=0;i<2;i++) { Slot p=t.slot(i); int debt=(bit(t.a.mask,i)?1:0)+(bit(t.b.mask,i)?1:0); int free=i==0?t.f0:t.f1; require(free>=0&&free<=1&&free+debt==1); require((p.phase==0)==(p.mask==0)&&p.epoch>=s.slot(i).epoch&&p.epoch<=2); }
        if(accepted&&!a.op.equals("reserve")&&!a.op.equals("close")) require(a.epoch==s.slot(a.slot).epoch);
    }
    public static void main(String[] args) {
        var actions=new ArrayList<Action>(); actions.add(new Action("close",0,0,0));
        for(int i=0;i<2;i++) { for(int m=1;m<=3;m++) actions.add(new Action("reserve",i,0,m)); for(int e=1;e<=3;e++) { for(String op:List.of("commit","cancel","recycle")) actions.add(new Action(op,i,e,0)); for(int j=0;j<2;j++) actions.add(new Action("settle",i,e,j)); } }
        var seen=new HashSet<State>(); var queue=new ArrayList<State>(); var rows=new TreeSet<String>(); seen.add(INIT);queue.add(INIT);
        int rejected=0,drains=0,maxRank=0;
        for(int i=0;i<queue.size();i++) { State s=queue.get(i);int progress=0;maxRank=Math.max(maxRank,rank(s));for(Action a:actions) { Outcome o=apply(s,a);check(s,a,o);if(o.result.equals("REJECTED")) rejected++;else if(s.closed) {progress++;drains++;}if(seen.add(o.s))queue.add(o.s);rows.add(s.key()+"|"+a.op+","+a.slot+","+a.epoch+","+a.arg+"|"+o.result+"|"+o.s.key()); }require(!s.closed||rank(s)==0||progress>0); }
        require(seen.size()==226&&rows.size()==8362&&rejected==7817&&drains==148&&maxRank==4);
        for(String row:rows)System.out.println(row);
        System.err.printf("states=%d transitions=%d rejected=%d drains=%d maxRank=%d%n",seen.size(),rows.size(),rejected,drains,maxRank);
    }
}

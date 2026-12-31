public final class InventoryOracle {
    static long states, transitions;
    static void visit(int cap, int base, int[] slots, int i, int sum) {
        if (i < slots.length) {
            for (int v = 0; v <= cap-base-sum; v++) {
                slots[i] = v; visit(cap, base, slots, i+1, sum+v);
            }
            return;
        }
        states++;
        int used = base+sum;
        for(int j=0;j<slots.length;j++) for(int reserve=0;reserve<2;reserve++)
        for(int effect=0;effect<2;effect++) for(int cost=0;cost<=8;cost++) {
            int prev=slots[j];
            boolean accepted=effect==1 && (reserve==1 ? prev==0 && cost>0 && cost<=cap-used : prev>0);
            int next=accepted ? (reserve==1 ? cost : 0) : prev;
            int actual=accepted ? (reserve==1 ? used+cost : used-prev) : used;
            int independent=base;
            for(int k=0;k<slots.length;k++) independent += k==j ? next : slots[k];
            if(actual!=independent || actual<base || actual>cap || next<0 || (!accepted && (next!=prev || actual!=used))) throw new AssertionError();
            transitions++;
        }
    }
    public static void main(String[] args) {
        for(int n=1;n<=4;n++) for(int cap=0;cap<=8;cap++) for(int base=0;base<=cap;base++) visit(cap,base,new int[n],0,0);
        System.out.println(states+" states, "+transitions+" transitions");
    }
}

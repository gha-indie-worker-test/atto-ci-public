// Host-only boundary witness for the actual atomic publisher implementation.
#include "ledger.hpp"
int main(){
    Ledger q;check(q.lock_free());
    std::jthread consumer([&]{for(;;){auto t=q.await_take();if(!t.epoch)break;check(q.finish(t));}});
    Ticket first{};
    for(unsigned e=1;e<=limit;++e){auto t=q.submit(0);check(t.epoch==e);if(e==1)first=t;else check(!q.cancel(first)&&!q.finish(first)&&!q.collect(first));check(q.await_collect(t)==done);}
    check(!q.submit(0).epoch);check(!q.cancel(first)&&!q.finish(first)&&!q.collect(first));
    auto other=q.submit(1);check(other.epoch==1&&q.await_collect(other)==done);
    q.close();consumer.join();check(!q.await_take().epoch&&!q.submit(2).epoch);
    std::cout<<"generations="<<limit<<" stale_checks="<<3*limit<<" exhaustion=1 other_owner_progress=1 close_wake=1\n";
}

// Host-only outer gate: no wait while the domain mutex is held.
#include "ledger.hpp"
#include <limits>
#include <mutex>
#include <optional>
class DomainLedger {
    std::mutex gate;
    std::optional<Ledger> inner{std::in_place};
    W domain;
    unsigned debt=0;
    bool closed=false;
public:
    struct Receipt {const DomainLedger* owner=nullptr;W domain=0;Ticket ticket{};};
    explicit DomainLedger(W first=1):domain(first){check(first!=0);}
private:
    bool exact(const Receipt& r) const {return r.owner==this&&r.domain==domain&&r.ticket.epoch!=0;}
public:
    Receipt submit(W d,unsigned i){std::lock_guard lock(gate);if(d!=domain||closed)return {};auto t=inner->submit(i);if(!t.epoch)return {};check(debt<N);++debt;return {this,d,t};}
    Receipt take(W d){std::lock_guard lock(gate);if(d!=domain||closed)return {};auto t=inner->take();return t.epoch?Receipt{this,d,t}:Receipt{};}
    bool cancel(Receipt r){std::lock_guard lock(gate);return exact(r)&&inner->cancel(r.ticket);}
    bool finish(Receipt r){std::lock_guard lock(gate);return exact(r)&&inner->finish(r.ticket);}
    bool collect(Receipt r){std::lock_guard lock(gate);if(!exact(r)||!inner->collect(r.ticket))return false;check(debt>0);--debt;return true;}
    bool close(W d){std::lock_guard lock(gate);if(d!=domain||closed)return false;inner->close();closed=true;return true;}
    bool rotate(W d){std::lock_guard lock(gate);if(d!=domain||!closed||debt||domain==std::numeric_limits<W>::max())return false;inner.emplace();++domain;closed=false;return true;}
};
int main(){
    {DomainLedger a,b;auto old=a.submit(1,0),foreign=b.submit(1,0);check(old.ticket.epoch==foreign.ticket.epoch);check(!a.cancel(foreign)&&!b.cancel(old));
     auto active=a.take(1);check(active.ticket.epoch==old.ticket.epoch);check(a.close(1)&&!a.rotate(1)&&!a.collect(old));check(a.finish(active)&&!a.rotate(1));check(a.collect(old)&&a.rotate(1));
     auto now=a.submit(2,0);check(now.ticket.epoch==old.ticket.epoch);check(!a.cancel(old)&&!a.finish(old)&&!a.collect(old)&&!a.close(1)&&!a.take(1).ticket.epoch);check(a.close(2)&&a.collect(now));check(b.close(1)&&b.collect(foreign));}
    DomainLedger q;constexpr unsigned domains=32,rounds=100;
    for(W d=1;d<=domains;++d){std::atomic<bool> stop{false};std::jthread consumer([&]{while(!stop.load(std::memory_order_acquire)){auto t=q.take(d);if(t.ticket.epoch)check(q.finish(t));else std::this_thread::yield();}});
      std::array<std::jthread,N> producers;for(unsigned i=0;i<N;++i)producers[i]=std::jthread([&,i]{DomainLedger::Receipt previous{};for(unsigned n=0;n<rounds;++n){auto t=q.submit(d,i);check(t.ticket.epoch==n+1);if(n)check(!q.cancel(previous)&&!q.finish(previous)&&!q.collect(previous));if((n+i)%2==0)q.cancel(t);while(!q.collect(t))std::this_thread::yield();previous=t;}});
      for(auto& p:producers){p.join();}check(q.close(d));stop.store(true,std::memory_order_release);consumer.join();check(q.rotate(d));}
    constexpr W max=std::numeric_limits<W>::max();DomainLedger edge(max-1);auto t=edge.submit(max-1,0);check(edge.close(max-1)&&edge.collect(t)&&edge.rotate(max-1));auto last=edge.submit(max,0);check(last.ticket.epoch==t.ticket.epoch&&!edge.cancel(t));check(edge.close(max)&&edge.collect(last)&&!edge.rotate(max)&&!edge.submit(max,0).ticket.epoch);
    std::cout<<"domains="<<domains<<" submissions="<<domains*N*rounds<<" stale_checks="<<domains*N*(rounds-1)*3<<" foreign_rejected=1 terminal_exhaustion=1\n";
}

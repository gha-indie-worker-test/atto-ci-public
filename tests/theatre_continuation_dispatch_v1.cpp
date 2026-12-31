#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
#include <utility>
// Trusted host reference: no callback, blocking wait, or carrier execution.
static void check(bool b){if(!b)std::abort();}
class Gate final{
    using U=std::uint64_t;
    enum Phase{idle,waiting,granted,active,cancelled};
    enum Cont{none,registered,queued,claimed};
    struct Record{U epoch=0;Phase phase=idle;Cont cont=none;};
    std::array<Record,3> r_{};std::array<unsigned,3> wait_{},ready_{};
    unsigned nw_=0,nr_=0,used_=0;bool closed_=false;std::mutex mu_;
public:
    enum class Result{invalid,pending,grant,cancel};
    struct Ticket{unsigned p=3;U epoch=0;};
    class Receipt{friend class Gate;Gate* owner_=nullptr;Ticket t_{};
    public:Receipt()=default;Receipt(const Receipt&)=delete;Receipt& operator=(const Receipt&)=delete;
        Receipt(Receipt&& x)noexcept:owner_(std::exchange(x.owner_,nullptr)),t_(x.t_){}
        Receipt& operator=(Receipt&&)=delete;~Receipt(){check(!owner_);}
    };
    bool request(unsigned p,Ticket& out){std::lock_guard<std::mutex> l(mu_);out={};
        if(closed_||p>=3||r_[p].phase!=idle||r_[p].epoch==std::numeric_limits<U>::max())return false;
        auto& r=r_[p];++r.epoch;r.phase=waiting;wait_[nw_++]=p;out={p,r.epoch};pump();return true;}
    Result suspend_or_take(Ticket t){std::lock_guard<std::mutex> l(mu_);
        if(!valid(t)||r_[t.p].cont!=none)return Result::invalid;
        if(r_[t.p].phase==waiting){r_[t.p].cont=registered;return Result::pending;}return take(t.p);}
    bool dispatch(Receipt& out){std::lock_guard<std::mutex> l(mu_);if(out.owner_||!nr_)return false;
        auto p=ready_[0];erase(ready_,nr_,0);check(r_[p].cont==queued);r_[p].cont=claimed;out.owner_=this;out.t_={p,r_[p].epoch};return true;}
    Result resume(Receipt& x){std::lock_guard<std::mutex> l(mu_);
        if(x.owner_!=this||!valid(x.t_)||r_[x.t_.p].cont!=claimed)return Result::invalid;
        auto p=x.t_.p;x.owner_=nullptr;r_[p].cont=none;return take(p);}
    bool cancel(Ticket t){std::lock_guard<std::mutex> l(mu_);if(!valid(t))return false;
        auto& r=r_[t.p];if(r.phase==waiting){unsigned i=0;while(i<nw_&&wait_[i]!=t.p)++i;check(i<nw_);erase(wait_,nw_,i);}
        else if(r.phase==granted){check(used_);--used_;}else return false;
        resolve(t.p,cancelled);pump();return true;}
    bool finish(Ticket t){std::lock_guard<std::mutex> l(mu_);if(!valid(t)||r_[t.p].phase!=active)return false;
        r_[t.p].phase=idle;check(used_);--used_;pump();return true;}
    void close(){std::lock_guard<std::mutex> l(mu_);closed_=true;nw_=0;
        for(unsigned p=0;p<3;++p){auto phase=r_[p].phase;if(phase==granted){check(used_);--used_;}if(phase==waiting||phase==granted)resolve(p,cancelled);}}
    unsigned used(){std::lock_guard<std::mutex> l(mu_);return used_;}
private:
    bool valid(Ticket t)const{return t.p<3&&t.epoch&&r_[t.p].epoch==t.epoch;}
    static void erase(std::array<unsigned,3>& q,unsigned& n,unsigned at){for(unsigned i=at+1;i<n;++i)q[i-1]=q[i];--n;}
    void resolve(unsigned p,Phase phase){auto& r=r_[p];r.phase=phase;if(r.cont==registered){check(nr_<3);r.cont=queued;ready_[nr_++]=p;}}
    void pump(){while(!closed_&&used_<2&&nw_){auto p=wait_[0];erase(wait_,nw_,0);++used_;resolve(p,granted);}}
    Result take(unsigned p){auto& r=r_[p];if(r.phase==granted){r.phase=active;return Result::grant;}if(r.phase==cancelled){r.phase=idle;return Result::cancel;}return Result::invalid;}
};
int main(){using R=Gate::Result;constexpr unsigned rounds=256;
    for(unsigned i=0;i<rounds;++i){Gate g,other;Gate::Ticket a,b,c;Gate::Receipt x,y;
        check(g.request(0,a)&&g.request(1,b)&&g.request(2,c));check(g.suspend_or_take(a)==R::grant&&g.suspend_or_take(b)==R::grant);
        check(g.suspend_or_take(c)==R::pending&&g.suspend_or_take(c)==R::invalid&&!g.dispatch(x));
        check(g.finish(a)&&g.dispatch(x)&&!g.dispatch(y)&&g.suspend_or_take(c)==R::invalid);
        Gate::Receipt moved(std::move(x));check(other.resume(moved)==R::invalid&&g.resume(x)==R::invalid);
        check(g.cancel(c)&&g.resume(moved)==R::cancel&&g.resume(moved)==R::invalid&&!g.dispatch(y));
        check(g.finish(b)&&g.used()==0);Gate::Ticket fresh;check(g.request(2,fresh)&&!g.cancel(c)&&g.suspend_or_take(fresh)==R::grant&&g.finish(fresh));}
    for(unsigned i=0;i<rounds;++i){Gate g;Gate::Ticket a,b,c;Gate::Receipt x;
        check(g.request(0,a)&&g.request(1,b)&&g.request(2,c)&&g.suspend_or_take(a)==R::grant&&g.suspend_or_take(b)==R::grant&&g.suspend_or_take(c)==R::pending);
        std::atomic<bool> go{false};std::thread p([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();check(g.finish(a));});
        std::thread q([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();check(g.cancel(c));});
        go.store(true,std::memory_order_release);p.join();q.join();check(g.dispatch(x)&&g.resume(x)==R::cancel&&!g.dispatch(x)&&g.finish(b)&&g.used()==0);}
    for(unsigned i=0;i<rounds;++i){Gate g;Gate::Ticket a,b,c;Gate::Receipt x,y;
        check(g.request(0,a)&&g.request(1,b)&&g.request(2,c)&&g.suspend_or_take(a)==R::grant&&g.suspend_or_take(b)==R::grant&&g.suspend_or_take(c)==R::pending&&g.finish(a));
        std::atomic<bool> go{false};bool first=false,second=false;
        std::thread p([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();first=g.dispatch(x);});
        std::thread q([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();second=g.dispatch(y);});
        go.store(true,std::memory_order_release);g.close();p.join();q.join();check(first!=second);check(g.resume(first?x:y)==R::cancel&&!g.dispatch(x)&&g.finish(b)&&g.used()==0);}
    std::cout<<"DISPATCH_PASS deterministic="<<rounds<<" finish_cancel="<<rounds<<" close_dispatch="<<rounds<<'\n';
}

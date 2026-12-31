#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
#include <utility>

// Host reference only. Gate outlives every receipt and running callback.
static void check(bool b){if(!b)std::abort();}
class Gate final {
    using U=std::uint64_t;
    enum Phase{idle,waiting,granted,cancelled,running};
    enum Cont{none,parked,queued,claimed};
    struct Record{U epoch=0;Phase phase=idle;Cont cont=none;bool charged=false;};
    inline static std::atomic<U> next_{1};
    static U identity(){auto n=next_.load();while(n!=std::numeric_limits<U>::max()){if(next_.compare_exchange_weak(n,n+1))return n;}return 0;}
    const U id_=identity();std::mutex mu_;std::array<Record,3> r_{};
    std::array<unsigned,3> wait_{},ready_{};unsigned nw_=0,nr_=0,used_=0;bool closed_=false;
public:
    enum class Result{invalid,pending,grant,cancel};
    class Ticket{friend class Gate;U owner_=0,epoch_=0;unsigned p_=3;};
    class Receipt{friend class Gate;Gate* gate_=nullptr;Ticket t_{};
    public:Receipt()=default;Receipt(const Receipt&)=delete;Receipt& operator=(const Receipt&)=delete;
        Receipt(Receipt&& o)noexcept:gate_(std::exchange(o.gate_,nullptr)),t_(o.t_){}
        Receipt& operator=(Receipt&&)=delete;~Receipt(){reset();}
        void reset()noexcept{if(gate_)gate_->abandon(*this);}
    };
    ~Gate(){std::lock_guard<std::mutex> l(mu_);check(!nw_&&!nr_&&!used_);for(const auto& r:r_)check(r.phase==idle&&r.cont==none);}
    bool request(unsigned p,Ticket& out){std::lock_guard<std::mutex> l(mu_);out={};
        if(!id_||closed_||p>=3||r_[p].phase!=idle||r_[p].epoch==std::numeric_limits<U>::max())return false;
        auto& r=r_[p];++r.epoch;r.phase=waiting;wait_[nw_++]=p;out=token(p);pump();return true;}
    Result park(Ticket t){std::lock_guard<std::mutex> l(mu_);if(!valid(t)||r_[t.p_].cont!=none)return Result::invalid;
        auto& r=r_[t.p_];if(r.phase==waiting){r.cont=parked;return Result::pending;}
        if(r.phase==granted||r.phase==cancelled){enqueue(t.p_);return Result::pending;}return Result::invalid;}
    bool dispatch(Receipt& out){std::lock_guard<std::mutex> l(mu_);if(out.gate_||!nr_)return false;
        auto p=ready_[0];erase(ready_,nr_,0);check(r_[p].cont==queued);r_[p].cont=claimed;out.gate_=this;out.t_=token(p);return true;}
    bool cancel(Ticket t){std::lock_guard<std::mutex> l(mu_);if(!valid(t))return false;auto& r=r_[t.p_];
        if(r.phase==waiting){unsigned i=0;while(i<nw_&&wait_[i]!=t.p_)++i;check(i<nw_);erase(wait_,nw_,i);}
        else if(r.phase==granted)refund(r);else return false;
        resolve(t.p_,cancelled);pump();return true;}
    template<class F> bool run(Receipt& x,F&& callback){unsigned p;Result result;
        {std::lock_guard<std::mutex> l(mu_);if(x.gate_!=this||!valid(x.t_)||r_[x.t_.p_].cont!=claimed)return false;
         p=x.t_.p_;auto& r=r_[p];check(r.phase==granted||r.phase==cancelled);result=r.phase==granted?Result::grant:Result::cancel;
         r.cont=none;r.phase=running;x.gate_=nullptr;}
        struct Scope{Gate& gate;unsigned p;~Scope(){gate.complete(p);}} scope{*this,p};
        std::forward<F>(callback)(result);return true;}
    void close(){std::lock_guard<std::mutex> l(mu_);closed_=true;nw_=0;
        for(unsigned p=0;p<3;++p){auto& r=r_[p];if(r.phase==granted)refund(r);if(r.phase==waiting||r.phase==granted)resolve(p,cancelled);}}
    unsigned used(){std::lock_guard<std::mutex> l(mu_);return used_;}
private:
    Ticket token(unsigned p)const{Ticket t;t.owner_=id_;t.epoch_=r_[p].epoch;t.p_=p;return t;}
    bool valid(Ticket t)const{return id_&&t.owner_==id_&&t.p_<3&&t.epoch_&&r_[t.p_].epoch==t.epoch_;}
    static void erase(std::array<unsigned,3>& q,unsigned& n,unsigned at){for(unsigned i=at+1;i<n;++i)q[i-1]=q[i];--n;}
    void enqueue(unsigned p){check(nr_<3);r_[p].cont=queued;ready_[nr_++]=p;}
    void resolve(unsigned p,Phase phase){auto& r=r_[p];r.phase=phase;if(r.cont==parked)enqueue(p);}
    void pump(){while(!closed_&&used_<2&&nw_){auto p=wait_[0];erase(wait_,nw_,0);++used_;r_[p].charged=true;resolve(p,granted);}}
    void refund(Record& r){if(r.charged){check(used_);--used_;r.charged=false;}}
    void abandon(Receipt& x)noexcept{std::lock_guard<std::mutex> l(mu_);check(x.gate_==this&&valid(x.t_)&&r_[x.t_.p_].cont==claimed);enqueue(x.t_.p_);x.gate_=nullptr;}
    void complete(unsigned p)noexcept{std::lock_guard<std::mutex> l(mu_);auto& r=r_[p];check(r.phase==running);refund(r);r.phase=idle;pump();}
};
int main(){using R=Gate::Result;constexpr unsigned rounds=256;
    for(unsigned i=0;i<rounds;++i){Gate g,foreign;Gate::Ticket a,b,c,f;Gate::Receipt x,y;
        check(g.request(0,a)&&g.request(1,b)&&g.request(2,c)&&!foreign.cancel(a));
        check(g.park(a)==R::pending&&g.park(b)==R::pending&&g.park(c)==R::pending);
        check(g.dispatch(x)&&g.used()==2);{Gate::Receipt moved(std::move(x));check(!foreign.run(moved,[](R){std::abort();}));}
        check(g.dispatch(y)&&g.run(y,[&](R r){check(r==R::grant&&!g.request(1,f));}));
        check(g.dispatch(x)); // abandoned A, before newly eligible C
        try{check(g.run(x,[&](R r){check(r==R::grant&&!g.cancel(a)&&!g.request(0,f));throw 1;}));}catch(int){}
        check(g.dispatch(y)&&g.run(y,[](R r){check(r==R::grant);})&&!g.dispatch(x)&&g.used()==0);
        check(!g.cancel(a));}
    for(unsigned i=0;i<rounds;++i){Gate g;Gate::Ticket a;Gate::Receipt x,y;check(g.request(0,a)&&g.park(a)==R::pending&&g.dispatch(x));
        std::atomic<bool> go{false};std::thread p([&]{while(!go.load())std::this_thread::yield();x.reset();});
        std::thread q([&]{while(!go.load())std::this_thread::yield();g.close();});go.store(true);p.join();q.join();
        check(g.dispatch(y)&&g.run(y,[](R r){check(r==R::cancel);})&&!g.dispatch(y)&&g.used()==0);}
    for(unsigned i=0;i<rounds;++i){Gate g;Gate::Ticket a;Gate::Receipt x,y;check(g.request(0,a)&&g.park(a)==R::pending&&g.dispatch(x));
        std::atomic<bool> started{false},done{false};std::thread p([&]{check(g.run(x,[&](R r){check(r==R::grant);started.store(true);while(!done.load())std::this_thread::yield();}));});
        while(!started.load()){std::this_thread::yield();}
        Gate::Ticket fresh;g.close();check(g.used()==1&&!g.cancel(a)&&!g.request(0,fresh)&&!g.dispatch(y));done.store(true);p.join();check(g.used()==0);}
    std::cout<<"RECOVERY_PASS unwind="<<rounds<<" abandon_close="<<rounds<<" running_close="<<rounds<<'\n';
}
